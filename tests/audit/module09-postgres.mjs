import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtemp, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'

const runtime = process.argv[2]
assert.ok(runtime, 'Pass an isolated directory containing embedded-postgres.')
const runtimeRequire = createRequire(resolve(runtime, 'package.json'))
const { default: EmbeddedPostgres } = await import(runtimeRequire.resolve('embedded-postgres'))
const db = new EmbeddedPostgres({
  databaseDir: await mkdtemp('/tmp/ielts-website-pg.'), user: 'postgres', password: 'module09-fixture',
  port: 47339, persistent: false, postgresFlags: ['-h', '127.0.0.1'], onLog() {}, onError(error) { console.error(error.message) }
})
await db.initialise()
await db.start()
const first = db.getPgClient()
const second = db.getPgClient()
await Promise.all([first.connect(), second.connect()])
try {
  console.log((await first.query('select version()')).rows[0].version)
  await first.query(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key,email text);
    create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users,created_at timestamptz not null);
    create table public.profiles(id uuid primary key references auth.users,role text not null default 'user');
    grant select on public.profiles to service_role;
    create function public.set_updated_at() returns trigger language plpgsql as
      $$ begin new.updated_at = clock_timestamp(); return new; end $$;
  `)
  for (const name of [
    '20260616135719_create_support_feedback', '20260629120000_admin_audit_logs',
    '20261025033357_repair_support_feedback_workflow_schema', '20261129020158_website_announcements_and_feedback_threads'
  ]) {
    await first.query(await readFile(`supabase/migrations/${name}.sql`, 'utf8'))
    console.log('PASS migration', name)
  }

  await first.query(await readFile('supabase/tests/website_announcements_and_feedback_threads.sql', 'utf8'))
  console.log('PASS lifecycle, authorization, existing ticket compatibility and idempotent timeline')

  const user = randomUUID()
  const sessions = [randomUUID(), randomUUID()]
  await first.query('insert into auth.users(id) values($1)', [user])
  await first.query("insert into public.site_announcements(title,content,audience,status,published_at) values('Concurrent','Body','all','published',clock_timestamp()-interval '2 seconds')")
  await first.query('insert into auth.sessions select session_id,$1,clock_timestamp() from unnest($2::uuid[]) x(session_id)', [user, sessions])
  await Promise.all([first.query('set role service_role'), second.query('set role service_role')])
  const claim = 'select * from public.claim_site_announcement($1,$2,true)'
  const results = await Promise.all([first.query(claim, [user, sessions[0]]), second.query(claim, [user, sessions[1]])])
  assert.deepEqual(results.map(({ rowCount }) => rowCount).sort(), [0, 1])
  assert.equal((await first.query('select count(*)::int n from public.site_announcement_receipts where user_id=$1', [user])).rows[0].n, 1)
  console.log('PASS two sessions, concurrent single announcement claim as service role')
} finally {
  await Promise.all([first.end(), second.end()])
  await db.stop()
}
