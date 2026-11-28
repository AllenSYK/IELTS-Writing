import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { mkdtemp, readFile } from 'node:fs/promises'

assert.ok(process.argv[2], 'Pass a directory containing embedded-postgres.')
const require = createRequire(resolve(process.argv[2], 'package.json'))
const { default: EmbeddedPostgres } = await import(require.resolve('embedded-postgres'))
const db = new EmbeddedPostgres({
  databaseDir: await mkdtemp('/tmp/ielts07-db.'), user: 'postgres', password: 'module07-fixture', port: 47337,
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
    create table auth.users(id uuid primary key, email text, phone text);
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
  await apply('migrations', '20260620131332_custom_task_uploads_and_phone_profiles')
  await apply('migrations', '20260623120000_study_plans_and_past_papers')
  await apply('migrations', '20260704120000_question_bank_display_metadata')
  await apply('migrations', '20260629120000_enhance_study_plans')
  await apply('migrations', '20260630190000_reconcile_study_plan_schema')
  await sql.query("alter table public.study_plan_tasks add column question_source text not null default 'question_bank'")
  await apply('migrations', '20261113053629_ai_writing_question_bank')
  await apply('migrations', '20261128210347_skill_mastery')
  await apply('migrations', '20261128213959_adaptive_learning_v2')
  await apply('tests', 'writing_assessment_versions')
  await apply('tests', 'writing_skill_mastery')
  await apply('tests', 'adaptive_learning_v2')
  console.log('PASS old scoring and skills, adaptive plan transaction, own evidence, bank filters and RLS')

  const user = '00000000-0000-4000-8000-000000000079'
  await sql.query('insert into auth.users(id) values ($1)', [user])
  const settings = { target: 7, minutes: 45, days: [1, 3, 5], timezone: 'UTC', examDate: null }
  const getContext = async () => (await sql.query("select public.adaptive_learning_context($1,'2026-11-28',true) as data", [user])).rows[0].data
  const commit = `select public.commit_adaptive_learning($1,'adaptive-writing-v2',$2,$3,$4,
    '2026-11-28','2026-11-28','2026-12-11',$5,$6,$7) as applied`
  const task = { date: '2026-11-30', task: 'task2', questionId: 'fixture-task2', source: 'built_in',
    title: 'Essay', minutes: 40, writingMode: 'task2', reason: { kind: 'coverage' },
    assignments: { task2: { question: { id: 'fixture-task2', promptLead: 'Prompt', promptDetail: 'Detail' } } } }
  const first = await getContext()
  const input = [user, first.revision, first.taskStamp, null, settings, {}, JSON.stringify([task])]
  const other = db.getPgClient()
  await other.connect()
  await sql.query('set role service_role')
  await other.query('set role service_role')
  try {
    const launches = await Promise.all([sql.query(commit, input), other.query(commit, input)])
    assert.deepEqual(launches.map(({ rows }) => rows[0].applied).sort(), [false, true])
    const created = await getContext()
    assert.equal(created.tasks.length, 1)
    const id = created.tasks[0].id
    await other.query('begin')
    const started = await other.query("select public.adaptive_learning_task($1,$2,'writing') as data", [user, id])
    assert.equal(started.rows[0].data.status, 'ok')
    const stale = sql.query(commit, [user, created.revision, created.taskStamp, created.profile.updated_at, settings, {}, JSON.stringify([])])
    await other.query('commit')
    assert.equal((await stale).rows[0].applied, false)
    const safe = await getContext()
    assert.equal(safe.tasks[0].status, 'in_progress')
    assert.equal((await sql.query(commit, [user, safe.revision, safe.taskStamp, safe.profile.updated_at, settings, {}, JSON.stringify([])])).rows[0].applied, true)
    assert.equal((await getContext()).tasks[0].id, id)
    console.log('PASS parallel first settings, stale revision rejected, started writing task preserved')
  } finally {
    await other.end()
  }
} finally {
  await sql.end()
  await db.stop()
}
