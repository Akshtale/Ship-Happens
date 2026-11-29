# Security notes

This is a training simulator meant to run on `localhost`. What is in place, and what is deliberately not:

**In place**
- **Approvals are server-side state, not a client assertion.** Changing Flagsmith takes two steps: `POST /missions/<id>/proposals` (the server validates the action and issues an unguessable, single-use, 120 s approval bound to that exact action and mission run), then `POST /missions/<id>/actions` with only `{proposalId}`. The action that is applied is the stored one; anything action-shaped in the approval body is ignored. Replays, forged ids, other missions and stale runs are rejected (403). *This is a protocol guarantee, not authentication:* the "human" part is the UI's approve button.
- **DNS-rebinding guard:** every request (API and static) is refused unless its `Host` is `localhost`, `127.0.0.1` or `::1` (extend with `ALLOWED_HOSTS`). Writes also require `Sec-Fetch-Site: same-origin|none` when a browser sends it, `Origin` matching `Host` (or naming a host the operator listed in `ALLOWED_HOSTS`, for proxies that rewrite `Host`), and `application/json`.
- **GitHub Codespaces:** `.devcontainer/start.sh` adds only that codespace's own two forwarded names. Forwarded ports are private by default; keep them private, because the app has no sign-in and Flagsmith uses the demo password.
- **No HTTP endpoint returns a credential.** The Flagsmith master API key used by the CLI demo is minted by `docker compose exec -T bridge node server/cli-env.js <mission>`: it requires the ability to exec into the container, and each call revokes the key the previous call created. `GET /missions/<id>/environment` returns only the environment's *client-side* SDK key, which is public by design.
- Strict CSP (`default-src 'none'`, no inline script/style, no external hosts), `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`.
- Whitelist validation of every action (type, feature, segment, booleans); the bridge only forwards mission-defined names to the Flagsmith Admin API. Mission ids are validated before they touch a path or URL.
- 16 KB body cap, per-address rate limits, request timeouts, no stack traces in responses.
- All published ports bind to `127.0.0.1`. Container: non-root user, read-only filesystem, all capabilities dropped, `no-new-privileges`.
- Zero npm runtime dependencies; the Flagsmith image is pinned to a patch version (`flagsmith/flagsmith:2.295.2`); `postgres:16-alpine` and `node:26-alpine` use major-version tags, not digests; Dependabot watches images and Actions.
- **The optional model agent cannot write.** Its tools only read what the server already fetched, plus "propose". Code rejects a proposal unless the segment matches every affected identity and no healthy one, and the flag is on for all of them; then the same single-use approval applies. The loop is limited to 8 model calls and a time limit, with one investigation per scenario at a time. Error texts and release notes could carry prompt injection: it can at worst produce a wrong but bounded proposal, or a misleading reason, which is shown as the model's own and unchecked.
- **The model address and key come only from server environment variables.** No request can change them, the key is sent only to that address (redirects are refused), and `GET /api/agent` returns just the model name.
- Regression tests for each of the above, including the attacks themselves (wrong `Host` with a matching `Origin`, cross-site fetch metadata, forged/replayed/tampered/cross-mission/stale approvals, and a scan proving no endpoint exposes a master key): `test/e2e.test.js`, `test/unit.test.js`.

**Not in place (do not expose this to a network)**
- If `AGENT_BASE_URL` points to a hosted service, identity ids, traits, error texts, release notes and segment rules are sent to it. A model on your own machine keeps them there. Use test data only.
- On Linux, a model server must listen on an address the container can reach. Do not expose it to your whole network without a firewall.
- No user authentication or multi-tenancy: one shared run per mission, and anyone who can reach the port can play. That is why the Host allow-list and loopback binding matter.
- The demo admin account and Django secret key are defaults; change them via `.env` (see `.env.example`).
- The browser-visible `GET` endpoints (state, console, postmortem) are unauthenticated by design.

**History:** an earlier revision exposed `GET /api/missions/<id>/cli-env`, which minted and returned an organisation master API key to any caller, and accepted a client-supplied `approved: true`. A security review found that a DNS-rebinding page could have used both. Both were removed (this revision). Keys minted during development lived only in throw-away local Postgres volumes (`docker compose down -v` destroys them); the one stray test key was revoked.

## The tool for your own Flagsmith (`connect/`)

This is the part that can touch a real project. It is a command-line program; the web app never receives your keys. It is read-only unless run with `--apply` and confirmed by typing the environment name at a terminal. It sends keys only to the configured addresses, requires https except to your own machine, refuses redirects and never follows pagination URLs from a response. It refuses environments with change requests or Feature Versioning. The only change to flag behaviour it makes is a segment override that turns one flag off, with an undo record. With a Feature Health webhook configured it also records a health event containing the segment name, a user count and one scrubbed error text; only the webhook's path is used, on the configured Flagsmith address. The scrubbing is pattern-based and can miss things. Details: [`connect/README.md`](connect/README.md#safety). It has not had an independent security review.

## Model servers and Shippy

- The browser never supplies a model server's address. The server looks at fixed local addresses (Ollama, LM Studio, llama.cpp) or uses `AGENT_BASE_URL`; `POST /api/model` can only pick a model that a found server lists. An API key goes only to `AGENT_BASE_URL`. `GET /api/models` returns names, never keys.
- Whether a server counts as local or private is decided by its whole host name or IP address, not by how the name starts.
- `POST /api/shippy` takes a question only. The server picks the notes; the model gets no tools and is not called when no note matches. Shippy's replies are shown as text, never HTML.
- The app has no sign-in: anyone who can reach it can change which model is used.

## Reporting a problem

For a security problem, use GitHub's **Report a vulnerability** button on the repository's Security tab if it is available; otherwise open an issue without exploit details and ask for a private contact. For anything else, open a GitHub issue.
