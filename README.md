# Route Analyzer

Orienteering sprint route choice analyzer and course design helper. Runs entirely in the browser.

```sh
bun install
bun dev        # dev server
bun run build  # production build to dist/
```

The route choice game lives at `/game`. Its content is local only for now: map PDFs and their route choices (`<map>.routes.json`) go in `public/game-maps/` (see `src/game/data/`). Draw route choices at `/game/admin` (dev server only), which saves them there. Hosting needs an SPA fallback (serve `index.html` for unknown paths).

`bun run autoroute <course> [legs…]` computes the fastest route for a course's legs from its map PDF and writes routes and debug images to `autoroute-out/` (`--raster`, or `--image <file> --dpi <n>`, routes on an image instead). Routing fixes for what the map can't tell (`<map>.routing.json`) are drawn in the admin's Fixes mode.
