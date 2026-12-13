# Route Analyzer

Orienteering sprint route choice analyzer and course design helper. Runs entirely in the browser.

```sh
bun install
bun dev        # dev server
bun run build  # production build to dist/
```

The route choice game lives at `/game`. Its content is local only for now: map PDFs and their route choices (`<map>.routes.json`) go in `public/game-maps/` (see `src/game/data/`). Draw route choices at `/game/admin` (dev server only), which saves them there. Hosting needs an SPA fallback (serve `index.html` for unknown paths).
