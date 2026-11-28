import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { mkdtemp, readFile } from 'node:fs/promises'

assert.ok(process.argv[2], 'Pass a directory containing embedded-postgres.')
const require = createRequire(resolve(process.argv[2], 'package.json'))
const { default: EmbeddedPostgres } = await import(require.resolve('embedded-postgres'))
const db = new EmbeddedPostgres({
  databaseDir: await mkdtemp('/tmp/ielts05-db.'), user: 'postgres', password: 'module05-fixture', port: 47335,
  persistent: false, postgresFlags: ['-h', '127.0.0.1'], onLog() {}, onError: console.error
})
await db.initialise()
await db.start()
const sql = db.getPgClient()
await sql.connect()
try {
  console.log((await sql.query('select version()')).rows[0].version)
  await sql.query(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    create table public.app_releases(status text, published boolean, created_at timestamptz);
    create function auth.uid() returns uuid language sql stable as
      'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
    create function public.set_updated_at() returns trigger language plpgsql as
      'begin new.updated_at := clock_timestamp(); return new; end';
    grant usage on schema auth to anon, authenticated, service_role;
  `)
  const apply = async (directory, file) => sql.query(await readFile(
    new URL(`../../supabase/${directory}/${file}.sql`, import.meta.url), 'utf8'))
  await apply('migrations', '20260615103000_r2_release_and_annotation_records')
  await sql.query('alter table public.writing_records add column user_id uuid references auth.users(id), add column revision_reason text')
  await apply('migrations', '20260619232239_account_records_and_agreements')
  await sql.query('grant select, insert, update, delete on public.writing_records to authenticated')
  await apply('migrations', '20261128173000_writing_assessment_versions')
  await apply('migrations', '20261128173500_writing_report_history')
  await apply('tests', 'writing_assessment_versions')
  console.log('PASS assessment trust and replay, mock raw weights, RLS, version selection, history and deletion')
} finally {
  await sql.end()
  await db.stop()
}
