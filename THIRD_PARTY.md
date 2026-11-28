# Third-party components

The app has **zero npm runtime dependencies**. Vendored assets and base images (Flagsmith is pinned to a patch version; Postgres and Node use major-version tags):

| Component | Version | License | Where |
|---|---|---|---|
| Inter (Latin subset, 500/600/700/800) | @fontsource 5.x | SIL OFL 1.1 | `public/fonts/` |
| JetBrains Mono (Latin subset, 400/600/700) | @fontsource 5.x | SIL OFL 1.1 | `public/fonts/` |
| Flagsmith (self-hosted) | `flagsmith/flagsmith:2.295.2` | BSD-3-Clause | Docker image |
| PostgreSQL | `postgres:16-alpine` | PostgreSQL License | Docker image |
| `@flagsmith/cli` (skill demo only) | 2.0.0 | BSD-3-Clause | pinned in `skill/.../demo-run.sh` |

Fonts are served from this origin, so the strict Content-Security-Policy (`default-src 'none'`) needs no external hosts.
| SHIP HAPPENS brand kit (logos, marks, mission-system icons, vessel schematic, hero art; SVG only) | v1.0 | Project-owned (supplied with the project) | `public/assets/brand/` |

The kit's own design spec and `tokens.css` were referenced by its README but not included in the handoff, so `public/css/tokens.css` is sampled from the kit's SVG palette. The kit's suggested `kubai-icons-react` was not used (the app has no React and no third-party icon dependency). All kit SVGs were checked for scripts and external references before inclusion and are loaded via `<img>` or as static geometry.
