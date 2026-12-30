// Runs every browser test file in its own process, one after the other: each file starts its own dev server and
// Chrome, and two files in one run have failed at the file level (shared start-up and shutdown), so they never share one.
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const files = readdirSync(here).filter((name) => name.endsWith('.browser.test.mjs')).sort()
let failed = 0
for (const file of files) {
  console.log(`\n=== ${file}`)
  const run = spawnSync(process.execPath, ['--test', path.join(here, file)], { stdio: 'inherit' })
  if (run.status !== 0) failed += 1
}
console.log(failed ? `\n${failed} of ${files.length} files failed` : `\nall ${files.length} files passed`)
process.exit(failed ? 1 : 0)
