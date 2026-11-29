'use strict';
// For the demo video: stands up a separate organisation that plays "your own project", runs the real command-line tool
// against it, and returns what the tool printed. The organisation is deleted again.
const path = require('path');
const { execFile } = require('child_process');

module.exports = async function ownProjectRun({ flagsmith, email, password, model }) {
  let token;
  const admin = async (method, url, body) => {
    const res = await fetch(`${flagsmith}/api/v1${url}`, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Token ${token}` }) }, body: body && JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${url} -> ${res.status} ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  };
  token = (await admin('POST', '/auth/login/', { email, password })).key;
  const org = await admin('POST', '/organisations/', { name: `Acme Demo ${Date.now()}` });
  try {
    const project = await admin('POST', '/projects/', { name: 'Acme Web', organisation: org.id });
    const environment = await admin('POST', '/environments/', { name: 'staging', project: project.id });
    for (const [name, description] of [
      ['new_checkout', 'New payment screen. Needs the PaymentSheet component from app build 4.2.'],
      ['search_suggestions', 'Type-ahead suggestions in the search box.'],
      ['loyalty_banner', 'Show the loyalty programme banner.'],
    ]) await admin('POST', `/projects/${project.id}/features/`, { name, description, default_enabled: true });
    for (const [name, property, operator, value] of [['old-app-builds', 'app_version', 'LESS_THAN', '4.2'], ['europe', 'region', 'EQUAL', 'eu']]) {
      await admin('POST', `/projects/${project.id}/segments/`, { name, project: project.id, rules: [{ type: 'ALL', conditions: [], rules: [{ type: 'ANY', conditions: [{ property, operator, value }] }] }] });
    }
    const root = path.join(__dirname, '..');
    const env = {
      ...process.env, FLAGSMITH_API_URL: flagsmith, FLAGSMITH_SDK_API_URL: flagsmith, FLAGSMITH_ENVIRONMENT_KEY: environment.api_key, FLAGSMITH_API_TOKEN: token, FLAGSMITH_API_KEY: '',
      AGENT_BASE_URL: model ? process.env.DEMO_MODEL_URL || 'http://localhost:11434/v1' : '', AGENT_MODEL: model || '', AGENT_REASONING_EFFORT: 'none',
    };
    const once = (extra) => new Promise((resolve, reject) => execFile(process.execPath, ['connect/triage.js', 'run', 'connect/examples/incident.example.csv', ...extra], { cwd: root, env, timeout: 240000 }, (error, stdout, stderr) => {
      if (!error) return resolve({ proposed: true, stdout });
      return error.code === 2 ? resolve({ proposed: false, stdout }) : reject(new Error(stderr || stdout || error.message));
    }));
    const check = await new Promise((resolve, reject) => execFile(process.execPath, ['connect/triage.js', 'check'], { cwd: root, env, timeout: 60000 }, (error, stdout, stderr) => (error ? reject(new Error(stderr || stdout || error.message)) : resolve(stdout))));
    if (model) {
      const run = await once([]);
      if (run.proposed) return { check, output: run.stdout, by: 'model', flags: '' };
      // a model can miss a fix that exists. The video then shows the rules, and its caption says why.
      console.warn('own-project run: the model proposed nothing; showing the built-in rules');
    }
    const rules = await once(['--rules']);
    if (!rules.proposed) throw new Error(`the rules proposed nothing:
${rules.stdout}`);
    return { check, output: rules.stdout, by: model ? 'rules-after-model' : 'rules', flags: ' --rules' };
  } finally { await admin('DELETE', `/organisations/${org.id}/`); }
};
