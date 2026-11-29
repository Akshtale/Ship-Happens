# Third-party components

The app has **zero npm runtime dependencies**. Vendored assets and base images (Flagsmith is pinned to a patch version; Postgres and Node use major-version tags):

| Component | Version | License | Where |
|---|---|---|---|
| Google Sans Flex (variable; Latin and Latin Extended) | @fontsource-variable 5.3.2 | SIL OFL 1.1 | `public/fonts/` |
| Bricolage Grotesque (variable; Latin) | @fontsource-variable 5.3.0 | SIL OFL 1.1 | `public/fonts/` |
| JetBrains Mono (Latin subset, 400/600/700) | @fontsource 5.x | SIL OFL 1.1 | `public/fonts/` |
| Flagsmith (self-hosted) | `flagsmith/flagsmith:2.295.2` | BSD-3-Clause | Docker image |
| PostgreSQL | `postgres:16-alpine` | PostgreSQL License | Docker image |
| `@flagsmith/cli` (skill demo only) | 2.0.0 | BSD-3-Clause | pinned in `skill/.../demo-run.sh` |
| SHIP HAPPENS brand (hexagon monogram, wordmark, SH-01 mission patch, app icon; plus status marks, interface icons and hero art; SVG and ICO) | v2 | Project-owned. The logo, wordmark and patch are vector drawings made for this project from the owner’s brand sheet | `public/assets/brand/` |
| [Open Bot Avatar](https://github.com/DominikScholz/open-bot-avatar), Shippy's animated face (published `dist` JavaScript, unchanged apart from removing source-map comments) | 0.5.2 | MIT, © 2026 Dominik Scholz | `public/vendor/open-bot-avatar/` (licence included) |
| Logos in the About dialog (GitHub, X, LinkedIn, Ollama, Docker, PostgreSQL, Node.js, WebGL), from [Simple Icons](https://github.com/simple-icons/simple-icons) | 13.21.0 | CC0-1.0 for the icon files; the logos are trademarks of their owners, used only to name and link to them | `public/js/logos.js` |

Fonts are served from this origin, so the strict Content-Security-Policy (`default-src 'none'`) needs no external hosts.

The interface icons in `public/js/icons.js` and the 3D vessel in `public/js/ship3d.js` are original and written for this project. The light and dark palettes in `public/css/tokens.css` are the project's own. No code from shadcn/ui, liquid-glass-js or Kubai Icons is included: the app has no React and no third-party UI or icon dependency. All kit SVGs were checked for scripts and external references before inclusion and are loaded via `<img>` or as static geometry.

## Used only to make the demo video

Not part of the app and not in this repository. The scripts in `scripts/trailer/` expect them to be installed separately.

| Tool | License | Used for |
|---|---|---|
| [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) speech model, run with [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx) 0.4.9 | Model Apache-2.0; runner MIT | The three synthetic narration voices |
| NumPy, soundfile | BSD-3-Clause | All sound effects and music are synthesized by `scripts/trailer/sound.py`; no samples or stock audio |
| FFmpeg, Playwright | LGPL/GPL (build-dependent); Apache-2.0 | Editing and screen recording |
