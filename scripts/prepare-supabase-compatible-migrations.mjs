import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const sources = new URL('../supabase/migrations/', import.meta.url)
const target = process.argv[2]
assert.ok(target, 'Pass a new, empty destination directory for the deployment migration plan.')

const historical = new Map([
  ['20260629120000_admin_audit_logs.sql', ['20260629120000_admin_audit_logs.sql',
    '3e3ed816c131fd65b626afcc76e4131b4190b973377c4a2c2a0498ddb7d7312d']],
  ['20260629120000_enhance_study_plans.sql', ['20260629120001_enhance_study_plans.sql',
    '1fb895323c1d27e95ebaa50aaf0bece06f487fa78e494aef33a68a1ec83511fe']],
  ['20260707120000_fix_task_type_and_timeout.sql', ['20260707120000_fix_task_type_and_timeout.sql',
    '5bdc08667bc8f00dbd46c69129099de55074a1c5a49cba37b1fdb0e80c2c5354']],
  ['20260707120000_profile_display_name.sql', ['20260707120001_profile_display_name.sql',
    '807b5ff6465e076b66355539bb9993bbfafebed5be36d9aaf5408c1edc1316e6']],
  ['20260630120000_clean_map_v1_data.sql', [null,
    '8203bb082da08d9e3bf0b4f3a04775c84b46099a73fb65a13d15d35f69efe9dc']]
])

const files = (await readdir(sources)).filter(name => /^\d{14}_.+\.sql$/.test(name)).sort()
const plan = await Promise.all(files.map(async source => {
  const sql = await readFile(new URL(source, sources))
  const sha256 = createHash('sha256').update(sql).digest('hex')
  const mapping = historical.get(source)
  if (mapping) assert.equal(sha256, mapping[1], source)
  return { source, file: mapping ? mapping[0] : source, sha256, sql }
}))
assert.ok([...historical.keys()].every(source => files.includes(source)))
const executable = plan.filter(entry => entry.file)
assert.equal(new Set(executable.map(entry => entry.file.split('_', 1)[0])).size, executable.length)
assert.deepEqual(executable.map(entry => entry.file), executable.map(entry => entry.file).sort())

await mkdir(resolve(target))
const subdir = join(resolve(target), 'supabase')
const migrations = join(subdir, 'migrations')
await mkdir(migrations, { recursive: true })
for (const { file, sql } of executable) await writeFile(join(migrations, file), sql, { flag: 'wx' })
await writeFile(join(resolve(target), 'migration-manifest.json'), JSON.stringify(plan.map(({ source, file, sha256 }) => ({
  source, file, sha256, ...(file ? {} : { reason: 'Protected historical cleanup failed replay and would delete map-v1 archives.' })
})), null, 2) + '\n', { flag: 'wx' })
console.log(JSON.stringify({ sources: files.length, migrations: executable.length, versionsUnique: true, archived: 1 }))
