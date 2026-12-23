// Run with: node --test src/i18n/locales.test.ts (no extra package: Node runs TypeScript itself).
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { describe, it } from 'node:test'

const LANGUAGES = ['he', 'en', 'ar', 'de', 'es', 'fr', 'pt', 'ru']
const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const locales = Object.fromEntries(LANGUAGES.map((lang) => [lang, read(`./locales/${lang}.json`)]))

const keysOf = (value: unknown, prefix = ''): string[] =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.entries(value).flatMap(([key, child]) => keysOf(child, `${prefix}${prefix ? '.' : ''}${key}`))
    : [prefix]

const sources = (dir: URL): string[] =>
  readdirSync(dir).flatMap((name) => {
    const url = new URL(name, dir)
    return statSync(url).isDirectory()
      ? name === 'locales' ? [] : sources(new URL(`${name}/`, dir))
      : /\.tsx?$/.test(name) && !name.endsWith('.test.ts') ? [readFileSync(url, 'utf8')] : []
  })

describe('the site translations', () => {
  it('has the same keys in all eight languages', () => {
    const reference = keysOf(locales.en).sort()
    for (const lang of LANGUAGES) assert.deepEqual(keysOf(locales[lang]).sort(), reference, `${lang} differs from en`)
  })

  it('has every key the pages ask for by a fixed name', () => {
    // The legal pages' texts live in their own file per language.
    const known = new Set([...keysOf(locales.en), ...keysOf(read('./locales/app-legal/en.json'))])
    const asked = new Set<string>()
    for (const code of sources(new URL('../', import.meta.url))) {
      for (const match of code.matchAll(/\bt\(\s*'([A-Za-z][\w.]*\.[\w.]+)'/g)) asked.add(match[1])
    }
    assert.ok(asked.size > 100, 'the keys were not found in the pages')
    assert.deepEqual([...asked].filter((key) => !known.has(key)), [])
  })
})
