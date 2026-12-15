import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { BACKEND_URL } from './src/constants/backend.ts'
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

/**
 * Content Security Policy for the built site, which embeds the card payment fields (PCI DSS 6.4.3).
 * Only our own scripts plus the Nuvei SDK may run, so an injected script cannot read the card page.
 * Build only: the dev server needs inline scripts. Challenge pages of card issuers are arbitrary
 * https origins, so frames stay open to https while scripts and connections are limited.
 */
function contentSecurityPolicy(): Plugin {
  const nuvei = 'https://*.safecharge.com https://*.nuvei.com'
  const policy = [
    "default-src 'self'",
    `script-src 'self' ${nuvei}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https:",
    `connect-src 'self' ${BACKEND_URL} ${nuvei}`,
    'frame-src https:',
    "object-src 'none'",
    "base-uri 'self'",
  ].join('; ')
  return {
    name: 'content-security-policy',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: policy },
        injectTo: 'head-prepend',
      },
    ],
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), brandName(), contentSecurityPolicy()],
})
