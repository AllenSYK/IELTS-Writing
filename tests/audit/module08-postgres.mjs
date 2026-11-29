import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
const runtime = process.argv[2]
assert.ok(runtime, 'Pass an isolated npm directory containing embedded-postgres.')
const runtimeRequire = createRequire(resolve(runtime, 'package.json'))
const { default: EmbeddedPostgres } = await import(runtimeRequire.resolve('embedded-postgres'))
import { mkdtemp, readFile } from 'node:fs/promises'
const repo = process.cwd()
const files = ['ai_gateway_ledger', 'ai_member_quota', 'membership_payments_v2']
const db = new EmbeddedPostgres({
  databaseDir: await mkdtemp('/tmp/ielts-membership-pg.'), user: 'postgres', password: 'module08-fixture',
  port: 47338, persistent: false, postgresFlags: ['-h','127.0.0.1'], onLog: () => {}, onError: (error) => console.error(String(error))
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
    create table auth.users(id uuid primary key,email text,raw_app_meta_data jsonb default '{}'::jsonb, raw_user_meta_data jsonb default '{}'::jsonb);
    insert into auth.users(id,email) values('00000000-0000-4000-8000-000000000081','legacy@example.invalid');
    create table public.profiles(id uuid primary key references auth.users(id),license_status text not null,role text not null default 'user');
    grant select on public.profiles to service_role;
  `)
  for (const file of [
    '20260629120000_admin_audit_logs','20261025160805_stripe_subscriptions','20261103194754_stripe_prepaid_memberships',
    '20261103231708_stripe_free_trials','20261103233739_preserve_trial_fields_during_rollout',
     '20261128093718_ai_gateway_usage_ledger','20261128101137_ai_member_quota',
    '20261129010933_membership_payments_v2'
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
  await sql.query(`
    insert into public.profiles(id,license_status) values('00000000-0000-4000-8000-000000000081','inactive');
    insert into public.stripe_billing_customers(user_id,stripe_account_id,livemode,stripe_customer_id)
      values('00000000-0000-4000-8000-000000000081','acct_module08_race',false,'cus_module08_race');
    insert into public.ai_quota_policies(tier,effective_at,inputs) values('pro',now()-interval '1 day',
      '{"price":"30","stripeFee":{"amount":"1"},"qrFee":{"amount":"1"},"infrastructure":"1","risk":"1","margin":"0.20","tax":"1","days":"30","budget":"12"}');
  `)
  const order = (await sql.query(`
    select * from public.membership_begin_order('00000000-0000-4000-8000-000000000081','test:acct_module08_race',
      gen_random_uuid(),'pro','stripe',null,'test-terms',null,'cus_module08_race')
  `)).rows[0]
  const second = db.getPgClient()
  await second.connect()
  try {
    const paidAt = new Date().toISOString()
    const payment = { phase: 'paid', observedAt: paidAt, paidAt, transactionId: 'pi_module08_race', amountMinor: 3000, currency: 'cny' }
    const statement = 'select public.membership_apply_payment($1,$2,$3,$4)'
    await Promise.all([
      sql.query(statement, [order.id, 'race-completed', 'checkout.session.completed', payment]),
      second.query(statement, [order.id, 'race-async', 'checkout.session.async_payment_succeeded', payment])
    ])
    const receipts = await sql.query("select count(*)::integer as periods from public.ai_quota_billing_periods where source_id=$1 and source='membership_order'", [order.id])
    assert.equal(receipts.rows[0].periods, 1)
    const orderEvents = await sql.query('select count(*)::integer as events from public.membership_order_events where order_id=$1', [order.id])
    assert.equal(orderEvents.rows[0].events, 2)
    console.log('PASS two concurrent Stripe fulfillment events create one order period')
  } finally {
    await second.end()
  }
} finally {
  await sql.end()
  await db.stop()
}
