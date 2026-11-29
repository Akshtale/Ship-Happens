#!/usr/bin/env node
'use strict';
// Feature-flag incident triage for your own Flagsmith. Read-only unless you pass --apply and confirm. No npm packages.
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { Client, configFrom } = require('./client');
const { parseReport } = require('./report');
const core = require('./core');
const { hookTarget, sendHealth } = require('../server/feature-health');
const { defaultScrub } = require('./integrations/collector');
const llm = require('../server/llm-agent');
const { Models } = require('../server/models');
const { isPrivateUrl } = require('../server/net');

const HELP = `Find which segment a release broke, and turn the flag off for that segment only.

  node connect/triage.js check                      test the connection (read-only)
  node connect/triage.js models                     list the models your server (or a local one) offers
  node connect/triage.js run report.json|report.csv investigate and propose (read-only)
  node connect/triage.js rollback record.json       undo an applied change (--force: even if changed since)
  node connect/triage.js health <flag> healthy|unhealthy ["note"]
                                                    mark a flag in Flagsmith Feature Health

With FLAGSMITH_HEALTH_WEBHOOK_URL set (Flagsmith: Project Settings > Feature Health > Webhook), an applied and
verified change also marks the flag unhealthy in Flagsmith, with the reason, for your whole team to see.

Options for run:
  --apply                 after the proposal, ask for confirmation, apply, and verify
  --model <name>          use this model (see "models"); without AGENT_BASE_URL, a local server is looked for
  --rules                 do not use a model, even if one is configured
  --exclude flag,flag     suspects already tried
  --json                  machine-readable result (read-only; cannot be combined with --apply)
  --allow-remote-model    send the evidence to a model that is not on this machine or your private network
  --records <dir>         where to save undo records (default: ./triage-records)

Configuration is by environment variables (see connect/README.md); with Node 20.6+ you can use
  node --env-file=triage.env connect/triage.js run report.csv
Exit codes: 0 done, 1 error, 2 nothing proposed, 3 applied but Flagsmith does not show the expected result.`;

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback; };
const command = args[0];
const file = args[1] && !args[1].startsWith('--') ? args[1] : null;
const clean = (s) => String(s).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, ''); // data from Flagsmith, reports and models reaches a terminal

const input = () => readline.createInterface({ input: process.stdin });
async function ask(question) {
  // an approval must come from a person at a terminal, not from a script or an AI agent that can pipe text
  if (!process.stdin.isTTY && process.env.TRIAGE_ALLOW_PIPED_APPROVAL !== '1') { console.log(`${question}\nNot applied: approval needs an interactive terminal (a person), not piped input.`); return ''; }
  process.stdout.write(question);
  const rl = input();
  const { value } = await rl[Symbol.asyncIterator]().next();
  rl.close();
  return String(value || '').trim();
}

const cli = (p, verb) => `flagsmith flag ${verb === 'delete' ? 'delete' : 'update'} ${core.shellArg(p.feature)}${verb === 'delete' ? '' : ' --disable'} --segment ${core.shellArg(p.segment)} --yes`;

/** Where to post health events, or null. Resolved against the Flagsmith address that already has the key. */
const healthTarget = (client) => (process.env.FLAGSMITH_HEALTH_WEBHOOK_URL ? hookTarget(process.env.FLAGSMITH_HEALTH_WEBHOOK_URL, client.config.api) : null);

function printTimeline(result) {
  const rows = (result.timeline || []).filter((t) => t.changed || t.unhealthy || t.audit.length);
  if (!rows.length) return;
  console.log('\nWhat Flagsmith says about the candidate flags (most recently changed first)');
  for (const t of rows.slice(0, 8)) {
    console.log(clean(`  ${t.feature}: ${t.changed ? `changed ${t.changed}` : 'no change time'}${t.unhealthy ? `; UNHEALTHY: ${t.unhealthy.reason || 'no reason given'}` : ''}`));
    for (const line of t.audit) console.log(clean(`      audit, ${line}`));
  }
  for (const s of result.supports || []) console.log(clean(`  + ${s}`));
}

function print(result) {
  if (result.steps.length) { console.log('\nInvestigation'); result.steps.forEach((s, i) => console.log(clean(`  ${i + 1}. ${s.capability}: ${s.finding}`))); }
  const s = result.source;
  if (s.kind === 'model') console.log(`\nInvestigated by ${s.model}: ${s.turns} model calls, ${s.tokens} tokens, ${(s.ms / 1000).toFixed(1)} s.`);
  else if (s.kind === 'rules') console.log(`\nInvestigated by the built-in rules (no model${s.fallback ? `: ${clean(s.fallback)}` : ''}).`);
  if (result.warnings.length) { console.log('\nRead before acting'); for (const w of result.warnings) console.log(clean(`  ! ${w}`)); }
}

/** --model wins over AGENT_MODEL. Asking for a model by name is what allows looking for a local server. */
async function chosenModel() {
  const wanted = option('--model', '');
  if (!wanted) return llm.config();
  const found = await new Models({ ...process.env, AGENT_MODEL: '' }).discover();
  const server = found.find((s) => s.models.some((m) => m.id === wanted));
  if (!server) throw new Error(`no model called "${wanted}" was found. List them with: node connect/triage.js models`);
  return llm.config({ ...process.env, AGENT_BASE_URL: server.base, AGENT_MODEL: wanted, AGENT_API_KEY: server.key });
}

async function listModels() {
  const found = await new Models().discover(true);
  if (!found.length) { console.log('No model server found. Start Ollama (or LM Studio, or llama.cpp), or set AGENT_BASE_URL to your server.'); return 2; }
  for (const s of found) {
    console.log(clean(`${s.name}${s.error ? `: ${s.error}` : ''}`));
    for (const m of s.models) console.log(clean(`  ${m.id}${m.tools === false ? '   (no tool calling: the incident agent cannot use it)' : m.tools ? '   (tool calling)' : ''}`));
  }
  console.log('\nUse one with --model <name>, or set AGENT_BASE_URL and AGENT_MODEL.');
  return 0;
}

/** Create the undo-record directory and prove a file can be written there. */
function prepareRecords(dir) {
  const probe = path.join(dir, `.write-test-${process.pid}`);
  try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(probe, ''); fs.unlinkSync(probe); } catch (e) {
    throw new Error(`cannot save undo records in "${dir}" (${e.code || e.message}). Nothing was changed. Choose another folder with --records.`);
  }
}

function printRollback({ undone, notes }) {
  if (undone) console.log('Undone.');
  for (const note of notes) console.log(clean(note));
}

async function run(client) {
  if (!file) throw new Error('which report? node connect/triage.js run report.json');
  if (flag('--apply') && flag('--json')) throw new Error('--json is read-only; run without it to apply.');
  const report = parseReport(fs.readFileSync(file, 'utf8'), file.toLowerCase().endsWith('.csv') ? 'csv' : 'json');
  let model = flag('--rules') ? null : await chosenModel();
  if (model && !isPrivateUrl(model.base) && !flag('--allow-remote-model')) {
    console.error(`The model at ${new URL(model.base).host} is not on this machine or a private network, so user ids, traits and error texts would leave it. Using the built-in rules. Pass --allow-remote-model to send them.`);
    model = null;
  }
  if (!flag('--json')) console.log(`Reading from Flagsmith: ${report.affected.length} failing and ${report.healthy.length} healthy users (nothing is written)...`);
  const facts = await core.gather(client, report);
  const result = await core.investigate(facts, { model, exclude: option('--exclude', '').split(',').filter(Boolean) });
  const blocker = core.writeBlocker(facts.environment);

  if (flag('--json')) {
    console.log(JSON.stringify({ environment: facts.environment.name, proposal: result.proposal, reason: result.reason, secondOpinion: result.agreement, flagsmithTimeline: result.timeline, flagsmithSupports: result.supports, warnings: result.warnings, suggestedRules: result.suggestions, steps: result.steps, source: result.source, writeBlocked: blocker, commands: result.proposal && { apply: cli(result.proposal), rollback: cli(result.proposal, 'delete') } }, null, 2));
    return result.proposal ? 0 : 2;
  }
  console.log(`Environment: ${clean(facts.environment.name)}`);
  print(result);
  printTimeline(result);
  if (!result.proposal) {
    console.log(clean(`\nNo change proposed. ${result.reason}`));
    if (result.suggestions.length) {
      console.log('\nA segment with one of these rules would match exactly the failing users in this sample:');
      for (const rule of result.suggestions) console.log(clean(`  ${rule}`));
      console.log('Check that it describes the real cause, create it in Flagsmith, then run this again.');
    }
    return 2;
  }
  const p = result.proposal;
  if (result.agreement === 'agrees') console.log('\nSecond opinion: the word-matching rules pick the same flag. That is two signals, not proof.');
  console.log(clean(`\nPROPOSAL: turn ${p.feature} OFF for segment "${p.segment}" in ${facts.environment.name}.`));
  console.log(clean(`Reason${result.source.kind === 'model' ? " (the model's own words, not verified)" : ''}: ${result.reason}`));
  console.log('Checked in this sample: the segment matches every failing user and no healthy one. Users outside the sample who match the rule are also affected.');
  console.log(clean(`CLI equivalent:  ${cli(p)}\nTo undo it:      ${cli(p, 'delete')}   (if the override did not exist before)`));
  if (!flag('--apply')) { console.log('\nNothing was changed. Run again with --apply to apply it after confirming.'); return 0; }
  if (blocker) { console.log(`\nNot applied: ${blocker}. Make the change through your normal process.`); return 1; }
  const health = healthTarget(client); // a bad webhook setting stops here, before anything is changed
  // what the approval rests on: it is read again after the confirmation, and any difference stops the change
  const { basis } = await core.readBasis(client, facts, p);
  const moved = core.diffBasis(core.investigatedBasis(facts, p), basis, p, facts);
  if (moved.length) { console.log(clean(`\nNot applied, and nothing was written. Changed while this was being investigated: ${moved.join('; ')}. Run again.`)); return 1; }
  if (health) console.log('\nAfter verification this also marks the flag unhealthy in Flagsmith Feature Health, with the error text (scrubbed).');
  if ((await ask(clean(`\nType the environment name (${facts.environment.name}) to apply: `))) !== facts.environment.name) { console.log('Not confirmed. Nothing was changed.'); return 0; }

  const dir = option('--records', 'triage-records');
  prepareRecords(dir); // no change without somewhere to keep its undo record
  const saved = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  const { record, saved: recorded } = await core.applyRecorded(client, facts.environment, p, saved, { facts, expect: basis }, (text) => console.log(clean(text)));
  console.log(recorded ? `\nApplied. Undo record: ${saved}` : `\nApplied. ${saved} still says pending; rollback works with it, or with the copy above.`);
  const check = await core.verify(client, facts, p.feature);
  if (check.ok) {
    console.log(`Flagsmith now serves ${clean(p.feature)} OFF to all ${report.affected.length} failing users, and the healthy users are unchanged.`);
    console.log('This does not prove the errors stopped. Watch your logs; if they continue, undo with:');
    console.log(`  node connect/triage.js rollback ${saved}`);
    if (health) {
      const errors = [...new Set(facts.identities.filter((i) => i.failing && i.symptom).map((i) => defaultScrub(i.symptom)))];
      try {
        await sendHealth(health, { environment: facts.environment.name, feature: p.feature, healthy: false, title: `Turned off for segment "${p.segment}"`, text: `${report.affected.length} failing users in the sample. ${errors[0] || ''}` });
        console.log(clean(`Marked ${p.feature} unhealthy in Flagsmith. When it is fixed: node connect/triage.js health ${core.shellArg(p.feature)} healthy`));
      } catch (e) { console.log(clean(`The change stands, but Feature Health could not be updated: ${e.message}`)); }
    }
    return 0;
  }
  console.log(clean(`Flagsmith does not show the expected result. Still on for: ${check.stillOn.join(', ') || 'none'}. Healthy users changed: ${check.changed.join(', ') || 'none'}.`));
  if ((await ask('Undo the change now? [y/N] ')).toLowerCase() === 'y') printRollback(await core.rollback(client, record));
  else console.log(`To undo: node connect/triage.js rollback ${saved}`);
  return 3;
}

async function main() {
  if (!command || flag('--help') || command === 'help') { console.log(HELP); return 0; }
  if (command === 'models') return listModels();
  const client = new Client(configFrom(process.env));
  if (command === 'check') {
    const environment = await client.environment();
    await core.assertNothingIsStored(client);
    const [features, segments] = await Promise.all([client.all(`/projects/${environment.project}/features/`), client.all(`/projects/${environment.project}/segments/`)]);
    console.log(clean(`Connected to environment "${environment.name}": ${features.length} flags (${features.filter((f) => !f.description).length} without a description), ${segments.length} segments.`));
    console.log('Checking users stores nothing in this Flagsmith (tested just now).');
    const blocker = core.writeBlocker(environment);
    console.log(blocker ? `Read and propose only: ${blocker}.` : 'This tool can apply segment overrides here when you pass --apply and confirm.');
    const model = llm.config();
    console.log(model ? `Model: ${model.model} at ${new URL(model.base).host}` : 'Model: none configured; the built-in rules will investigate.');
    return 0;
  }
  if (command === 'run') return run(client);
  if (command === 'rollback') {
    if (!file) throw new Error('which record? node connect/triage.js rollback triage-records/<file>.json');
    const record = JSON.parse(fs.readFileSync(file, 'utf8'));
    const found = await core.inspectRollback(client, record); // read-only
    const force = flag('--force');
    if (found.action === 'none') { console.log(clean(found.message)); return 0; }
    if (found.action === 'conflict') {
      console.log(clean(found.message));
      if (!force) { console.log('Not rolled back. Nothing was changed. To undo it anyway, add --force.'); return 1; }
      console.log(clean(`--force will ${found.overwrites}.`));
    }
    const { name } = found.environment;
    if ((await ask(clean(`Undo "${record.feature} off for ${record.segment}". Type the environment name (${name}) to confirm: `))) !== name) { console.log('Not confirmed. Nothing was changed.'); return 0; }
    printRollback(await core.rollback(client, record, { force, expect: found }));
    return 0;
  }
  if (command === 'health') {
    const [, feature, status, note = ''] = args;
    if (!feature || !['healthy', 'unhealthy'].includes(status)) throw new Error('usage: node connect/triage.js health <flag> healthy|unhealthy ["note"]');
    const target = healthTarget(client);
    if (!target) throw new Error('set FLAGSMITH_HEALTH_WEBHOOK_URL (Flagsmith: Project Settings > Feature Health > Webhook).');
    const environment = await client.environment();
    if (!(await client.all(`/projects/${environment.project}/features/`)).some((f) => f.name === feature)) throw new Error(`there is no flag called "${feature}" in this project.`);
    if ((await ask(clean(`Mark ${feature} ${status} in ${environment.name}. Type the environment name to confirm: `))) !== environment.name) { console.log('Not confirmed. Nothing was changed.'); return 0; }
    await sendHealth(target, { environment: environment.name, feature, healthy: status === 'healthy', title: status === 'healthy' ? 'Recovered' : 'Reported by triage', text: defaultScrub(note) });
    console.log(clean(`${feature} is marked ${status}.`));
    return 0;
  }
  console.log(HELP);
  return 1;
}

main().then((code) => { process.exitCode = code; }, (e) => { console.error(clean(`Error: ${e.message}`)); process.exitCode = 1; });
