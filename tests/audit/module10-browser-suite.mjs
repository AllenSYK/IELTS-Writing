import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const output = process.argv[2] && resolve(process.argv[2])
assert.ok(output, 'Pass an artifact directory for the isolated release verification.')
await mkdir(output, { recursive: true })
const baseline = join(dirname(fileURLToPath(import.meta.url)), 'browser-baseline.mjs')
const runs = [
  ['01', 'shared controls, recovery and keyboard'],
  ['04', 'write, personal upload and reviewed intake'],
  ['05', 'score, annotations, model examples and PDF'],
  ['06', 'skills, exercise and first-answer lock'],
  ['07', 'target, calendar, practice draft and analytics'],
  ['08', 'sandbox checkout, proof and membership'],
  ['09', 'website, announcements, sharing and threads']
]
const summary = {}
for (const [module, story] of runs) {
  const directory = join(output, 'module-' + module)
  const child = spawn(process.execPath, [baseline, directory], {
    env: { ...process.env, [`MODULE${module}_ONLY`]: '1' },
    stdio: 'inherit', signal: AbortSignal.timeout(180_000)
  })
  const status = await new Promise((resolveExit, reject) => {
    child.once('error', reject)
    child.once('exit', resolveExit)
  }).catch((error) => {
    console.error(story, error.message)
    return 1
  })
  const report = await readFile(join(directory, 'browser.json'), 'utf8').then(JSON.parse).catch(() => null)
  summary[module] = { story, exitCode: status, checks: report?.[`module${module}`] ?? null }
}
await writeFile(join(output, 'summary.json'), JSON.stringify(summary, null, 2) + '\n')
assert.ok(Object.values(summary).every(result => result.exitCode === 0), 'One or more browser journeys failed.')
