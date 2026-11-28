import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { mkdtemp, readFile } from 'node:fs/promises'

assert.ok(process.argv[2], 'Pass a directory containing embedded-postgres.')
const runtime = createRequire(resolve(process.argv[2], 'package.json'))
const { default: EmbeddedPostgres } = await import(runtime.resolve('embedded-postgres'))
const db = new EmbeddedPostgres({
  databaseDir: await mkdtemp('/tmp/ielts04-db.'), user: 'postgres', password: 'module04-fixture', port: 47334,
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
    create schema private;
    create schema storage;
    create table auth.users(id uuid primary key, email text, phone text);
    create table public.profiles(id uuid primary key references auth.users(id), email text);
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit integer, allowed_mime_types text[]);
    create table storage.objects(bucket_id text, name text);
    create function auth.uid() returns uuid language sql stable as
      'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
    create function storage.foldername(text) returns text[] language sql immutable as 'select string_to_array($1, ''/'')';
    create function public.set_updated_at() returns trigger language plpgsql as
      'begin new.updated_at := now(); return new; end';
    grant usage on schema auth to anon, authenticated, service_role;
  `)
  for (const file of [
    '20260620131332_custom_task_uploads_and_phone_profiles','20260621040923_automate_uploaded_task_recognition',
    '20260623120000_study_plans_and_past_papers','20260624120000_exam_sessions_and_recalled_questions',
    '20260624150000_past_paper_admin_editing','20260704120000_question_bank_display_metadata',
    '20261128151527_writing_question_intake'
  ]) {
    await sql.query(await readFile(new URL(`../../supabase/migrations/${file}.sql`, import.meta.url), 'utf8'))
    console.log('PASS migration', file)
  }
  await sql.query(await readFile(new URL('../../supabase/tests/writing_question_intake.sql', import.meta.url), 'utf8'))
  console.log('PASS upload ownership, isolated review, approval, appearance sources, filters, 350+ seeded browse, archival and restore')

  const actor = '00000000-0000-4000-8000-000000000043'
  await sql.query('insert into auth.users(id) values ($1)', [actor])
  const entry = [{
    row: 1, raw: {}, issues: [], duplicates: [], features: { exactHash: 'concurrency-only', vector: { version: 1 } },
    question: {
      taskType: 'task2', title: 'Concurrency', questionText: 'What could planners do to improve public transport?',
      summary: '', sourceType: 'exam_recall', sourceUrl: 'https://example.invalid/source', examDate: '2025-01-02', examYear: 2025,
      examSession: 'morning', examMode: 'computer', completeness: 'complete', reliability: 'single_report',
      task1VisualTypes: [], task2QuestionType: 'direct_question', topics: ['transport']
    }
  }]
  const make = async () => (await sql.query('select public.create_question_bank_preview($1,$2,$3,$4) as id',
    [actor, 'test.csv', 'csv', JSON.stringify(entry)])).rows[0].id
  const first = await make()
  const second = await make()
  const other = db.getPgClient()
  await other.connect()
  try {
    await sql.query('begin')
    const apply = 'select public.apply_question_bank_batch($1,$2,array[1]) as result'
    assert.deepEqual((await sql.query(apply, [actor, first])).rows[0].result, { created: 1 })
    const parallel = other.query(apply, [actor, second])
    await sql.query('commit')
    assert.deepEqual((await parallel).rows[0].result, { linked: 1 })
    console.log('PASS concurrent approvals preserve one canonical question and one appearance')
  } finally {
    await sql.query('rollback')
    await other.end()
  }
} finally {
  await sql.end()
  await db.stop()
}
