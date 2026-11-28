# Third-party components

The app has **zero npm runtime dependencies**. Vendored assets and base images (Flagsmith is pinned to a patch version; Postgres and Node use major-version tags):

| Component | Version | License | Where |
|---|---|---|---|
| Chakra Petch (Latin subset, 500/600/700) | @fontsource 5.3.0 | SIL OFL 1.1 | `public/fonts/` |
| JetBrains Mono (Latin subset, 400/600/700) | @fontsource 5.x | SIL OFL 1.1 | `public/fonts/` |
| Flagsmith (self-hosted) | `flagsmith/flagsmith:2.295.2` | BSD-3-Clause | Docker image |
| PostgreSQL | `postgres:16-alpine` | PostgreSQL License | Docker image |
| `@flagsmith/cli` (skill demo only) | 2.0.0 | BSD-3-Clause | pinned in `skill/.../demo-run.sh` |

Fonts are served from this origin, so the strict Content-Security-Policy (`default-src 'none'`) needs no external hosts.
