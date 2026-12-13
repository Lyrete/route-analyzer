import fs from 'node:fs/promises'
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const GAME_MAPS = path.resolve(import.meta.dirname, 'public/game-maps')

/** Coordinate pairs on one line each, so the routes files stay readable. */
const formatRoutes = (data: unknown) =>
  JSON.stringify(data, null, 2).replace(/\[\s+(-?[\d.]+),\s+(-?[\d.]+)\s+\]/g, '[$1, $2]') + '\n'

/**
 * Dev only: lets the game admin (`/game/admin`) save route choices and routing fixes into
 * `public/game-maps/<map>.routes.json` and `<map>.routing.json` (local files, not committed).
 */
function gameAdmin(): Plugin {
  return {
    name: 'game-admin',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__game-admin/routes/', async (req, res, next) => {
        if (req.method !== 'PUT') return next()
        const name = decodeURIComponent((req.url ?? '').replace(/^\//, ''))
        if (!/^[\w.-]+\.(routes|routing)\.json$/.test(name)) {
          res.statusCode = 400
          return res.end('Bad file name')
        }
        let body = ''
        for await (const chunk of req) body += chunk
        try {
          const text = formatRoutes(JSON.parse(body))
          await fs.mkdir(GAME_MAPS, { recursive: true })
          await fs.writeFile(path.join(GAME_MAPS, name), text)
          res.statusCode = 204
          res.end()
        } catch (err) {
          res.statusCode = 400
          res.end(String(err))
        }
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), gameAdmin()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
})
