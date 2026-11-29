# Contributing

## Run it

```bash
docker compose up -d --build     # Postgres, Flagsmith and the app on http://localhost:3000
npm test                         # needs the stack running and Node 22 or newer
```

There are no npm packages to install, and that is on purpose.

## Where things are

| Folder | What lives there |
|---|---|
| `server/` | HTTP server, scenario engine, incident agent, model discovery, Shippy's model brain |
| `connect/` | The command-line triage for your own Flagsmith |
| `public/` | The web app: plain ES modules and CSS, no build step |
| `missions/` | Scenarios as JSON |
| `test/` | Unit tests, and tests against a live Flagsmith |

## Rules

- **No npm runtime dependencies.** Vendored code goes in `public/vendor/` with its licence and a line in `THIRD_PARTY.md`.
- **The content security policy is strict:** no inline scripts, no `style="…"` attributes, no external hosts. Set styles from script through the DOM.
- **Nothing changes a flag without a person's approval.** The agent and Shippy must not gain a tool or action that writes.
- **Say what was not tested.** Claims in the docs should be ones a test or a recorded run supports.
- Add a test for new behaviour. Run `npm test` before opening a pull request.

## Add to Shippy's knowledge

Add a note in `public/js/shippy-brain.js` with a few example questions, then add one of them to `test/shippy.test.js`.
