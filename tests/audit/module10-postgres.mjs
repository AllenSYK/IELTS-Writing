import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtemp, readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'

const runtime = process.argv[2]
assert.ok(runtime, 'Pass an isolated npm directory containing embedded-postgres.')
const require = createRequire(resolve(runtime, 'package.json'))
const { default: EmbeddedPostgres } = await import(require.resolve('embedded-postgres'))
const database = new EmbeddedPostgres({
  databaseDir: await mkdtemp('/tmp/ielts10-job-acl.'), user: 'postgres', password: 'local-test-only',
  port: 47340, persistent: false, postgresFlags: ['-h', '127.0.0.1'], onLog() {},
  onError(error) { console.error(error.message) }
})
await database.initialise()
await database.start()
const db = database.getPgClient()
await db.connect()
try {
  const directory = 'supabase/migrations'
  const migrations = (await readdir(directory)).filter(name => /^\d+_.+\.sql$/.test(name)).sort()
  const identifiers = new Map()
  for (const name of migrations) {
    const id = name.split('_', 1)[0]
    identifiers.set(id, [...identifiers.get(id) ?? [], name])
  }
  const duplicateVersions = [...identifiers.values()].filter(values => values.length > 1)
  console.log(JSON.stringify({ migrationFiles: migrations.length, duplicateVersions }))
  await db.query(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  `)
  for (const name of ['20260701120000_study_plan_jobs_and_adjustment_points', '20260705120000_generation_job_reliability']) {
    await db.query(await readFile(`${directory}/${name}.sql`, 'utf8'))
  }

  const signature = 'public.get_active_generation_job(uuid)'
  async function privilege(role) {
    return (await db.query('select has_function_privilege($1, $2, $3) as allowed', [role, signature, 'EXECUTE'])).rows[0].allowed
  }
  assert.equal(await privilege('authenticated'), true, 'Verify before-migration ACL on pre-existing function')
  await db.query(await readFile(`${directory}/20261129022558_restrict_generation_job_rpc.sql`, 'utf8'))
  for (const role of ['anon', 'authenticated']) assert.equal(await privilege(role), false)
  assert.equal(await privilege('service_role'), true)

  const owner = randomUUID()
  const other = randomUUID()
  await db.query('insert into auth.users(id) values($1),($2)', [owner, other])
  await db.query("insert into public.study_plan_generation_jobs(user_id,status,current_step) values($1,'queued','release-test')", [owner])
  await db.query('set role service_role')
  const own = await db.query('select message,status from public.get_active_generation_job($1)', [owner])
  assert.deepEqual(own.rows, [{ message: 'release-test', status: 'queued' }])
  const unrelated = await db.query('select id from public.get_active_generation_job($1)', [other])
  assert.deepEqual(unrelated.rows, [])
  await db.query('reset role')

  await db.query("insert into public.study_plan_generation_jobs(user_id,status,current_step) values($1,'queued','other-user')", [other])
  await db.query('set role anon')
  await assert.rejects(db.query('select id from public.get_active_generation_job($1)', [owner]), { code: '42501' })
  await db.query('reset role')

  await db.query('set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [owner])
  await assert.rejects(db.query('select id from public.get_active_generation_job($1)', [other]), { code: '42501' })
  const directOwn = await db.query('select user_id from public.study_plan_generation_jobs')
  assert.deepEqual(directOwn.rows, [{ user_id: owner }])
  console.log('PASS legacy generation-job ACL, existing service call and existing RLS path')
} finally {
  await db.end()
  await database.stop()
}
