import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
const runtime = process.argv[2]
assert.ok(runtime, 'Pass an isolated npm directory containing embedded-postgres.')
const runtimeRequire = createRequire(resolve(runtime, 'package.json'))
const { default: EmbeddedPostgres } = await import(runtimeRequire.resolve('embedded-postgres'))
import { mkdtemp, readFile } from 'node:fs/promises'
const repo = process.cwd()
const files = ['ai_gateway_ledger', 'ai_member_quota']
const db = new EmbeddedPostgres({
  databaseDir: await mkdtemp('/tmp/ielts-quota-pg.'), user: 'postgres', password: 'module03-fixture',
  port: 47333, persistent: false, postgresFlags: ['-h','127.0.0.1'], onLog: () => {}, onError: (error) => console.error(String(error))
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
    create table auth.users(id uuid primary key,email text);
    create table public.profiles(id uuid primary key references auth.users(id),license_status text not null);
    grant select on public.profiles to service_role;
  `)
  for (const file of [
    '20260629120000_admin_audit_logs','20261025160805_stripe_subscriptions','20261103194754_stripe_prepaid_memberships',
    '20261103231708_stripe_free_trials','20261103233739_preserve_trial_fields_during_rollout',
    '20261128093718_ai_gateway_usage_ledger','20261128101137_ai_member_quota'
  ]) {
    await sql.query(await readFile(`${repo}/supabase/migrations/${file}.sql`,'utf8'))
    console.log('PASS migration',file)
  }
  for (const file of files) {
    try {
      await sql.query(await readFile(`${repo}/supabase/tests/${file}.sql`,'utf8'))
      console.log('PASS test',file)
    } catch (error) {
      console.error(error)
      await sql.query('rollback')
      process.exitCode = 1
    }
  }
  const user = '00000000-0000-4000-8000-000000000031'
  const model = '00000000-0000-4000-8000-000000000032'
  const policy = '00000000-0000-4000-8000-000000000033'
  await sql.query(`
    insert into auth.users(id,email) values ('${user}','concurrency@example.invalid');
    insert into public.profiles(id,license_status) values ('${user}','active');
    insert into public.stripe_billing_customers values ('${user}','acct_local',false,'cus_concurrency');
    insert into public.stripe_billing_payments (checkout_session_id,payment_intent_id,stripe_customer_id,user_id,
      stripe_account_id,livemode,amount,currency) values ('cs_concurrency','pi_concurrency','cus_concurrency','${user}','acct_local',false,1999,'cny');
    insert into public.ai_quota_policies(id,tier,effective_at,inputs) values ('${policy}','pro',now()-interval '1 day',
      '{"price":"100","stripeFee":{"amount":"1"},"qrFee":{"amount":"1"},"infrastructure":"1","risk":"1","tax":"1","margin":"0.1","days":"30","budget":"30"}');
    insert into public.ai_quota_billing_periods(user_id,source,source_id,starts_at,ends_at,ordered_at,tier,channel,revenue_cny,evidence,policy_id)
      select user_id,'stripe_payment',checkout_session_id,paid_at,expires_at,paid_at,
        'pro','stripe',19.99,'fixture','${policy}' from public.stripe_billing_payments where user_id='${user}';
    insert into public.model_configs(id,model_id,version,definition,encrypted_api_key) values
      ('${model}',gen_random_uuid(),1,'{"maxInputTokens":1000,"maxOutputTokens":1000}','fixture');
    insert into public.model_price_versions values ('${model}',1,1);
    insert into public.ai_quota_model_bounds values ('${model}',0,'fixture');
  `)
  const plan = JSON.stringify([{ feature: 'essay_grading', version: model, calls: 1, input: 1000, output: 1000 }])
  const devices = Array.from({ length: 15 }, () => db.getPgClient())
  await Promise.all(devices.map((device) => device.connect()))
  try {
    await sql.query('begin')
    const open = "select public.ai_quota_open($1,$2,'single_grading',$3,true) as result"
    const first = (await sql.query(open, [user, 'device-a', plan])).rows[0].result
    assert.equal(first.state, 'open')
    let completed = 0
    const parallel = devices.map((device, index) => device.query(open, [user, 'device-' + (index + 1), plan]).then(({ rows }) => {
      completed += 1
      return rows[0].result
    }))
    await new Promise((done) => setTimeout(done, 150))
    assert.equal(completed, 0)
    await sql.query('commit')
    assert.deepEqual((await Promise.all(parallel)).map(({ state }) => state), devices.map(() => 'busy'))
    assert.equal((await sql.query("select count(*)::int as count from public.ai_quota_operations where user_id=$1 and closed_at is null", [user])).rows[0].count, 1)
    await sql.query('select public.ai_quota_close($1,$2)', [user, first.id])
    assert.equal((await devices[0].query(open, [user, 'device-after-release', plan])).rows[0].result.state, 'open')
    console.log('PASS 16 PostgreSQL connections preserve exactly one metered admission and release')
  } finally {
    await sql.query('rollback')
    await Promise.all(devices.map((device) => device.end()))
  }
} finally {
  await sql.end()
  await db.stop()
}
