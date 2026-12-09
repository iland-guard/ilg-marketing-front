import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { BRAND_NAME, PERSONA_NAME } from './src/constants/brand.ts'

/** Static app-link fallback pages in public/ that use the placeholders below. */
const BRANDED_STATIC_PAGES = ['app/notifications', 'app/whatsapp/verified']

const PLACEHOLDERS: Record<string, string> = {
  '%BRAND_NAME%': BRAND_NAME,
  '%PERSONA_NAME%': PERSONA_NAME,
}

function fillBrand(text: string): string {
  return Object.entries(PLACEHOLDERS).reduce(
    (filled, [placeholder, value]) => filled.replaceAll(placeholder, value),
    text,
  )
}

/** Fills the brand placeholders in index.html and in the static pages from the constants. */
function brandName(): Plugin {
  let publicDir = 'public'
  let outDir = 'dist'
  return {
    name: 'brand-name',
    configResolved(config) {
      publicDir = config.publicDir
      outDir = resolve(config.root, config.build.outDir)
    },
    // Before Vite's own %ENV% replacement, which would warn about an unknown variable.
    transformIndexHtml: {
      order: 'pre',
      handler: fillBrand,
    },
    // Public files are served and copied as they are, so the static pages are filled here.
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const page = req.url?.split('?')[0].replace(/^\//, '')
        if (!page || !BRANDED_STATIC_PAGES.includes(page)) return next()
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.end(fillBrand(readFileSync(join(publicDir, page), 'utf8')))
      })
    },
    writeBundle() {
      for (const page of BRANDED_STATIC_PAGES) {
        const file = join(outDir, page)
        const filled = fillBrand(readFileSync(file, 'utf8'))
        const left = Object.keys(PLACEHOLDERS).find((placeholder) => filled.includes(placeholder))
        if (left) throw new Error(`${left} left in ${file}`)
        writeFileSync(file, filled)
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), brandName()],
})
