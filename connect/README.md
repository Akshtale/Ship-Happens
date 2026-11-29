# Use it on your own project

A release is behind a Flagsmith flag. It works for most of your users and breaks for some. This tool finds the segment that describes **who** is affected, suggests **which** flag to blame, and turns that flag off **for that segment only** once you confirm.

It works with your website, backend, mobile app, jobs or database changes, in any language, as long as the risky change sits behind a Flagsmith flag. It talks only to Flagsmith's public APIs. No npm packages.

```
your logs / database / app  ──►  report (who fails, who is fine, error texts)
your Flagsmith              ──►  what each of those users is served, flags, segments
                                     │
                                     ▼
                      proposal ──► checks ──► you confirm ──► override ──► re-check ──► your logs
```

## 1. Before an incident: make your project triageable

| Do this | Why |
|---|---|
| Put each risky change behind **its own flag** | That is what can be switched off |
| Write in each flag's **description** what the release does and needs ("needs database migration 42", "needs app 4.2+") | It is how an error is matched to a release. This matters more than anything else here |
| Send Flagsmith the **traits** that releases depend on: versions, region, plan, schema version, client, network | Segments can only use what Flagsmith can see |
| Create **segments** for the cohorts that tend to break | The tool proposes existing segments. It suggests a rule when none fits, but does not create one |

Not only user traits: an identity can be a tenant, a device, a service instance or a job. Use whatever identifier your code passes to Flagsmith. For a database change, send a trait such as `schema_version` or `db_region` for the tenant, and gate the new query path on the flag.

## 2. Configure

Needs Node 20.6 or newer, or Docker.

```bash
git clone https://github.com/Akshtale/Ship-Happens.git && cd Ship-Happens
cp connect/examples/triage.example.env triage.env     # fill it in; Git ignores it
node --env-file=triage.env connect/triage.js check
```

Without Node:

```bash
docker run --rm -it --env-file triage.env -v "$PWD:/work" -w /work node:26-alpine node connect/triage.js check
```

(Inside Docker, `localhost` means the container. For a Flagsmith or model on your own machine use `host.docker.internal`.)

| Variable | Meaning |
|---|---|
| `FLAGSMITH_API_URL`, `FLAGSMITH_SDK_API_URL` | Leave out for hosted Flagsmith. Set both for self-hosted (SDK defaults to the API address) |
| `FLAGSMITH_ENVIRONMENT_KEY` | The environment to investigate. Use a server-side key if some flags are server-only |
| `FLAGSMITH_API_KEY` or `FLAGSMITH_API_TOKEN` | An organisation API key, or your account token. Read access is enough until you apply |

`check` also proves that looking up users **stores nothing** in your Flagsmith. Users are sent as *transient*; if your Flagsmith version stores them anyway, the tool stops.

## 3. Make the report

You need **failing users with their error texts** and **healthy users from the same period**. Healthy users are required: they are how the tool knows who else a change would hit. Aim for at least 3 failing and 10 healthy, and include healthy users that resemble the failing ones.

**CSV** ([example](examples/incident.example.csv)): `id`, `status` (`failing` or `healthy`), `error`, then one column per trait.

**JSON:**

```json
{ "affected": [{ "id": "user-100", "traits": { "app_version": 3.9 }, "error": "PaymentSheet is not available" }],
  "healthy":  [{ "id": "user-200", "traits": { "app_version": 4.8 } }],
  "floatTraits": ["app_version"] }
```

- `id` is the identifier your app gives Flagsmith.
- `traits` may be left out if your app already stores them in Flagsmith. Traits in the report override stored ones for this lookup only.
- In CSV, a value is read as a number only if nothing is lost: `4.10` and `007` stay text, and `4.0` is a decimal.
- `floatTraits` lists traits your app sends as **decimals**. JSON cannot tell `4.0` from `4`, and Flagsmith compares them differently. In CSV, writing `4.0` is enough.
- One kind of error per report works best.

Ways to produce it:

| Source | How |
|---|---|
| A SQL database or log table | [`integrations/export-incident.sql`](integrations/export-incident.sql) (PostgreSQL, with MySQL notes) |
| A Node.js backend | [`integrations/collector.js`](integrations/collector.js) |
| A Python backend | [`integrations/collector.py`](integrations/collector.py) |
| Log files, Sentry, Datadog, a warehouse | Export the same columns from your query or search |
| A website or mobile app | Report errors to your backend with the user's flag identifier and traits, then use any row above |

For example, in Express:

```js
const incidents = require('./collector').createCollector();
const who = (req) => [req.user.id, { plan: req.user.plan, app_version: Number(req.get('x-app-version')) }];

app.use((req, res, next) => { res.on('finish', () => { if (req.user && res.statusCode < 400) incidents.ok(...who(req)); }); next(); });
app.use((err, req, res, next) => { if (req.user) incidents.fail(...who(req), err.message); next(err); });
```

Keep any endpoint that serves `incidents.report()` behind your own authentication. With several app instances, merge their reports or query your central logs.

## 4. Investigate, then decide

```bash
node --env-file=triage.env connect/triage.js run my-incident.csv            # read-only
node --env-file=triage.env connect/triage.js run my-incident.csv --apply    # asks you to type the environment name
node --env-file=triage.env connect/triage.js rollback triage-records/<file>.json
```

**What is checked by code** before you see a proposal: the segment matches every failing user and no healthy one **in your report**, using the same segment rules as Flagsmith; and the flag is on for every failing user.

**What is not proven:** that this flag causes the errors, and who outside your report matches the segment. Open the segment in Flagsmith and think about everyone in it.

After applying, the tool asks Flagsmith again and confirms the failing users now get the flag off and the healthy ones are unchanged. **Only your logs can show the errors stopped.** If they do not, roll back and try `--exclude that_flag`.

### Safety

- Read-only unless you pass `--apply` **and** type the environment name at a terminal. Piped input is refused, so a script or an AI agent cannot approve itself.
- It will not write to an environment that requires **change requests** or uses **Feature Versioning**; it gives you the command to run through your normal process.
- It changes flag behaviour in one way only: a segment override that turns one flag off. So that the new override applies, it is moved to the top, which reorders that flag’s other segment overrides (rollback puts them back, see below). It never edits segment rules, default flag states or users. If you configure a Feature Health webhook, it also records a health event, and says so before you confirm.
- **Nothing is written if things moved while you decided.** After you confirm, it reads again what the proposal rests on: the environment's write rules, the flag's default state and value, the segment's rules, the flag's segment overrides (segment, priority, on or off) and what each user in your report is served for that flag. If anything differs, it stops and names it. This is a check just before writing, not a lock: a change made in the instant between the two is not seen.
- **The undo record comes first.** It is saved as `pending` before the first write, then replaced with `applied`, or `failed` if the write failed and left nothing behind. It holds no credentials. If a run is interrupted, the record stays `pending` and `rollback` works with it: it undoes only an override that looks like the one this tool would have made, and otherwise tells you what to check. If the final record cannot be saved, it is printed.
- **Rollback does not undo other people's changes.** It first checks that the override is the same one, still off, with the same value. If not, it refuses and explains. `rollback <record> --force` says what it will overwrite, then asks you to type the environment name. If the override is already gone, nothing is done. Records made by earlier versions hold no value, so only the first two are checked.
- **Priorities.** Rollback of a new override restores the other overrides' earlier priorities, skipping deleted ones. If overrides were added or reordered since, it leaves their order alone and tells you.
- Keys are sent only to the addresses you configure, over https (plain http only to your own machine, unless you set `FLAGSMITH_ALLOW_HTTP=1` on a network you trust). Redirects are refused.
- `TRIAGE_ALLOW_PIPED_APPROVAL=1` removes the terminal requirement. It exists for the automated tests; setting it anywhere else gives up that guard.

## What Flagsmith already knows

Every run also asks Flagsmith for evidence and prints it next to the proposal. It does not change which flag is picked; it helps **you** judge it.

- **What changed:** when each candidate flag was last changed in this environment. You get a warning if the suspect has not changed in a week while another candidate changed within a day. (A code deploy can break an unchanged flag.)
- **Feature Health:** if Grafana, your monitoring or a colleague has already marked a flag unhealthy, you see the reason. It supports the proposal, or warns you when it points elsewhere.
- **Audit log:** matching entries, when your plan returns them. Our free self-hosted instance returned none.

To **write** to Feature Health, create a webhook provider in Flagsmith (Project Settings > Feature Health), and set `FLAGSMITH_HEALTH_WEBHOOK_URL`. After an applied change is verified, the flag is marked unhealthy with the segment and the first error text, with common personal data and credentials removed. Mark it fixed with `node connect/triage.js health <flag> healthy`. The URL is a secret: the tool uses only its path, on your configured Flagsmith address, and never prints it.

## 5. Optional: use a model

```bash
node connect/triage.js models                                  # what a local Ollama, LM Studio or llama.cpp offers
node --env-file=triage.env connect/triage.js run incident.csv --model <name>
```

`--model` finds the local server that offers that model. For any other OpenAI-compatible server with tool calling, set `AGENT_BASE_URL` and `AGENT_MODEL` (and `AGENT_API_KEY` if it needs one).

User ids, traits, error texts, flag descriptions and segment rules go to that server. If it is not on your machine or private network, the tool refuses unless you add `--allow-remote-model`. Only `localhost`, `host.docker.internal` and private IP addresses count as private; a host name such as `box.local` counts as remote.

The model sees up to 8 users of each kind, 20 flags and 20 segments; code checks its proposal against **all** users. For large projects, give a local model a bigger context window (`OLLAMA_CONTEXT_LENGTH=8192`).

## 6. Automation and AI assistants

`run report.json --json` prints the proposal, warnings, evidence and the Flagsmith CLI commands, and changes nothing. Exit code 0 means a proposal, 2 means none, 1 an error. Use it in an alert handler, a CI job or a chat bot, and let a person apply it. An AI coding assistant can also follow the [`flagsmith-incident-triage` skill](../skill/flagsmith-incident-triage/SKILL.md), which works with the Flagsmith CLI directly.

## How far to trust the suspect

We scored proposals on eight incidents in separate test projects (backend, database, migration, authentication, web, realtime and one outage no flag explains). `node scripts/eval-connect.js` repeats this.

| Investigator | Right | Wrong proposal |
|---|---|---|
| `qwen3.5:4b` | 7 of 8 | 1: it blamed an unrelated flag for a full disk |
| Rules only | 6 of 8 | 2: fooled by a flag that mentioned the same noun; missed a link with no shared words |

**These are not unseen test cases.** The first run scored the model 6 of 8: on one incident it ran out of turns. Because of that and similar stalls we now make it decide after a few turns. We also added the **UNCONFIRMED SUSPECT** warning after seeing the first results: it appears when the rules cannot confirm the model, or when only word matching supports a proposal. On these cases all 5 proposals where model and rules agreed were right, and the wrong one carried the warning (so did 2 right ones). Eight small cases written by us cannot show how often that will hold on yours. **Treat every proposal as a lead to check, not a verdict.**

## Limits

- **Tested against self-hosted Flagsmith 2.295.2 only.** Hosted Flagsmith uses the same public APIs, but we had no account to test it with. Run `check` and a read-only `run` first.
- Segments that use percentage splits or evaluation-context rules cannot be decided outside Flagsmith and are skipped, with a warning. The same applies to decimal rules on a trait not marked as a decimal.
- `REGEX` rules are evaluated with JavaScript's regular expressions, which differ from Flagsmith's in advanced syntax.
- It handles one cause at a time, and only causes that switching a flag **off** for a segment can fix. A bad flag *value*, a data migration already applied, or a failure unrelated to flags needs another fix.
- Up to 500 users per report.
