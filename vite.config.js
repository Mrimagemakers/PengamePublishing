import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import GATE from './src/data/gate-settings.json' with { type: 'json' }

// Publish website artwork already uploaded to the repository's images/ folder.
function publishWebsiteImages() {
  return {
    name: 'publish-website-images',
    apply: 'build',
    generateBundle() {
      const folder = join(process.cwd(), 'images')
      for (const name of readdirSync(folder)) {
        if (!/\.webp$/i.test(name)) continue
        this.emitFile({
          type: 'asset',
          fileName: 'images/' + name,
          source: readFileSync(join(folder, name)),
        })
      }
    },
  }
}

// gate-config.json tells the sign-in gate in each game (public/pengame-gate.js) whether
// sign-in is switched on and where the access server lives. Off unless VITE_GATE_ENABLED is true or locked.
function gateConfig() {
  return {
    name: 'gate-config',
    apply: 'build',
    generateBundle() {
      const apiUrl = (process.env.VITE_GAMEPASS_API_URL || GATE.apiUrl || '').replace(/\/$/, '')
      const mode = process.env.VITE_GATE_ENABLED || GATE.gateEnabled
      const lockedList = process.env.VITE_LOCKED_GAMES || GATE.lockedGames || ''
      // VITE_GATE_ENABLED=true: every game with the gate script asks for sign-in.
      // VITE_GATE_ENABLED=locked: only the games in VITE_LOCKED_GAMES move behind the lock; the rest stay open.
      const enabled = mode === 'true' && Boolean(apiUrl)
      const live = (enabled || mode === 'locked') && Boolean(apiUrl)
      this.emitFile({ type: 'asset', fileName: 'gate-config.json', source: JSON.stringify({ enabled, apiUrl: live ? apiUrl : '', locked: live ? lockedList.split(',').map(s => s.trim()).filter(Boolean) : [] }) })
    },
  }
}

export default defineConfig({
  logLevel: 'error',
  // The site is served from the root of pengamepublishing.com (the github.io
  // address redirects there). A relative base breaks pages two levels deep,
  // such as /game-pass/library, because their assets load from the wrong folder.
  base: '/',
  plugins: [react(), publishWebsiteImages(), gateConfig()],
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
})
