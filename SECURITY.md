# Security notes

This is a training simulator meant to run on `localhost`. What is in place, and what is deliberately not:

**In place**
- All published ports bind to `127.0.0.1`; the demo credentials never leave your machine.
- Strict CSP (`default-src 'none'`, no inline script/style, no external hosts), `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`.
- CSRF guard: cross-origin write requests are refused (`Origin` must match `Host`); writes require `application/json`.
- Whitelist validation of every action (type, feature, segment, booleans); the bridge only forwards mission-defined names to the Flagsmith Admin API.
- 16 KB body cap, per-address rate limits, request timeouts, no stack traces in responses.
- Every state change requires `approved: true` (the human gate) and is audit-logged.
- Container: non-root user, read-only filesystem, all capabilities dropped, `no-new-privileges`.
- Zero npm runtime dependencies; Docker images pinned (`flagsmith/flagsmith:2.295.2`); Dependabot watches images and Actions.
- Mission ids are validated (`^[a-z0-9][a-z0-9_-]{0,63}$`) before they touch a path or URL.

**Not in place (do not expose this to a network)**
- No user authentication or multi-tenancy: one shared run per mission.
- `GET /api/missions/<id>/cli-env` hands out a Flagsmith master API key so the CLI demo works. Disable with `ENABLE_CLI_ENV=0`.
- The demo admin account and secret key are defaults; change them via `.env` (see `.env.example`).

Report issues by opening a GitHub issue.
