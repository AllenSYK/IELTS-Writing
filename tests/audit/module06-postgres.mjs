import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { mkdtemp, readFile } from 'node:fs/promises'

assert.ok(process.argv[2], 'Pass a directory containing embedded-postgres.')
const require = createRequire(resolve(process.argv[2], 'package.json'))
const { default: EmbeddedPostgres } = await import(require.resolve('embedded-postgres'))
const db = new EmbeddedPostgres({
  databaseDir: await mkdtemp('/tmp/ielts06-db.'), user: 'postgres', password: 'module06-fixture', port: 47336,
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
    create schema private;
    create schema storage;
    create table public.profiles(id uuid primary key references auth.users, email text);
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit integer, allowed_mime_types text[]);
    create table storage.objects(bucket_id text, name text);
    create function storage.foldername(text) returns text[] language sql immutable as 'select string_to_array($1, ''/'')';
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
  await apply('migrations', '20260623120000_study_plans_and_past_papers')
  await apply('migrations', '20260704120000_question_bank_display_metadata')
  await apply('migrations', '20261128210347_skill_mastery')
  await apply('tests', 'writing_assessment_versions')
  await apply('tests', 'writing_skill_mastery')
  console.log('PASS current and superseded evidence, source offsets, BKT, revision, scheduling, hint weighting, eligibility and RLS')
  const user = '00000000-0000-4000-8000-000000000066'
  await sql.query('insert into auth.users(id) values ($1)', [user])
  await sql.query('set role service_role')
  const exercise = { id: 'fixture:concurrent', version: 'fixture', skill: 'lang_verb_form', task: 'task2',
    questionKey: 'concurrent', questionType: 'choice', format: 'choice', difficulty: .4, options: ['left', 'right'] }
  const opened = await sql.query('select public.open_writing_drill($1,$2,null) as result', [user, exercise])
  const id = opened.rows[0].result.id
  const other = db.getPgClient()
  await other.connect()
  try {
    await other.query('set role service_role')
    await sql.query('begin')
    const claim = 'select public.claim_writing_drill($1,$2,$3) as result'
    const first = (await sql.query(claim, [user, id, 'left'])).rows[0].result
    assert.equal(first.status, 'claimed')
    const concurrent = other.query(claim, [user, id, 'right'])
    await sql.query('commit')
    assert.equal((await concurrent).rows[0].result.status, 'locked')
    const finish = 'select public.finish_writing_drill($1,$2,$3,$4) as result'
    const results = await Promise.all([
      sql.query(finish, [user, id, first.lease, { score: 0, feedback: 'First result' }]),
      other.query(finish, [user, id, first.lease, { score: 0, feedback: 'Second result' }])
    ])
    assert.deepEqual(results[0].rows[0].result, results[1].rows[0].result)
    const { rows } = await sql.query('select count(*)::int count from public.active_skill_evidence where attempt_id=$1', [id])
    assert.equal(rows[0].count, 1)
    console.log('PASS two simultaneous service-role connections preserve the first answer and one settlement')
  } finally {
    await other.end()
  }
} finally {
  await sql.end()
  await db.stop()
}
