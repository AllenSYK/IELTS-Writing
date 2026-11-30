import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export async function verifyBackendMath(db, newConnection) {
  const vectors = JSON.parse(execFileSync('python3', [fileURLToPath(new URL(
    '../../research/algorithm_reference/verification_vectors.py', import.meta.url
  ))], { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } }))
  const knowledge = vectors.knowledge.map(row => row.input)
  const query = `select private.writing_bkt_step(
    (v->>0)::float8,(v->>1)::float8,(v->>2)::float8,(v->>3)::float8,(v->>4)::float8,(v->>5)::float8,(v->>6)::boolean
  ) as actual from jsonb_array_elements($1::jsonb) with ordinality as j(v,i) order by i`
  const started = performance.now()
  const values = (await db.query(query, [JSON.stringify(knowledge)])).rows
  const batchMs = performance.now() - started
  const errors = values.map(({ actual }, index) => Math.abs(actual - vectors.knowledge[index].expected))
  assert.ok(values.every(({ actual }) => actual >= 0 && actual <= 1))
  assert.ok(Math.max(...errors) < 1e-12)
  const [price, fee, infrastructure, risk, tax, margin, days] = vectors.finance.inputs
  const expected = vectors.finance.expected
  const policy = { price, stripeFee: { amount: fee }, qrFee: { amount: '0' },
    infrastructure, risk, tax, margin, days, budget: expected.safe }
  const { actual } = (await db.query('select public.ai_quota_preview($1) as actual', [JSON.stringify(policy)])).rows[0]
  assert.equal(actual.valid, true)
  const pfbrmErrors = Object.fromEntries(['safe', 'five', 'daily', 'weekly'].map(key =>
    [key, Math.abs(actual[key] - Number(expected[key]))]))
  for (const error of Object.values(pfbrmErrors)) assert.ok(error < 1e-12)

  const learners = [randomUUID(), randomUUID()]
  const id = 'Q-T2-' + 'a'.repeat(64)
  const connections = []
  try {
    await db.query('insert into auth.users(id) select unnest($1::uuid[])', [learners])
    await db.query(`insert into public.canonical_questions(
      canonical_question_id,short_code,fingerprint,task_type,question_type,source_kind,prompt_text,question_payload,is_shareable)
      values($1,'T2-AAAAAAAA',$2,'task2','audit','ai_generated','Synthetic quiz','{}',true)`, [id, id.slice(5)])
    for (let i = 0; i < 8; i++) {
      const client = newConnection()
      await client.connect()
      connections.push(client)
    }
    const draw = (client, user) => client.query(
      "select * from public.draw_shared_pool_question($1,'task2','audit',p_start_id=>$2)", [user, id])
    const race = await Promise.all(connections.map(client => draw(client, learners[0])))
    assert.equal(race.reduce((sum, row) => sum + row.rowCount, 0), 1)
    assert.equal((await draw(db, learners[1])).rowCount, 1)

    const timings = []
    for (let i = 0; i < 30; i++) {
      await db.query('select public.release_shared_question_reservation($1,$2)', [learners[1], id])
      const start = performance.now()
      await draw(db, learners[1])
      timings.push(performance.now() - start)
    }
    timings.sort((a, b) => a - b)
    return { bkt: { cases: values.length, maxAbsoluteError: Math.max(...errors), batchMs,
      example: { input: knowledge[0], expected: vectors.knowledge[0].expected, actual: values[0].actual } },
    pfbrm: { expected, actual, errors: pfbrmErrors },
    concurrentDraw: { connections: connections.length, grants: 1, separateLearnerGrant: 1 },
    poolSingleCandidate: { count: timings.length, p50Ms: timings[14], p95Ms: timings[28] } }
  } finally {
    await Promise.all(connections.map(client => client.end()))
    await db.query('delete from public.canonical_questions where canonical_question_id=$1', [id])
    await db.query('delete from auth.users where id=any($1::uuid[])', [learners])
  }
}
