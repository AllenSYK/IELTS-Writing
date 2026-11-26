import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'node:http'
import { createClient } from '@supabase/supabase-js'
import { withMembershipEntitlements, type MembershipEntitlement } from '@/lib/billing/entitlements'
import { membershipSummary } from '@/lib/billing/membership'
import { resolveAdminMembership } from '@/lib/admin/membership'
import { createMembershipGrantHandler } from '@/lib/admin/membership-grants-handler'
import type { requireAdminService } from '@/lib/web-license/admin-api'
import type { WebLicenseAccessSnapshot } from '@/lib/web-license/access'

const now = Date.parse('2026-11-04T12:00:00Z')
const userId = '10633f9c-3655-4d4d-835b-8f776ced996d'
const snapshot: WebLicenseAccessSnapshot = {
  profile: { id: userId, email: 'member@example.test', phone: null, role: 'user', license_status: 'inactive',
    license_expires_at: null, display_name: null, manual_average_score: null }, activation: null, license: null
}
const entitlement: MembershipEntitlement = {
  id: 'aca40f61-4643-4367-b3e3-572103dadc74', user_id: userId, source: 'admin', plan: 'standard',
  starts_at: '2026-11-04T12:00:00Z', expires_at: '2026-12-04T12:00:00Z', status: 'active',
  duration_days: 30, reason: '服务补偿', created_at: '2026-11-04T12:00:00Z', last_used_at: null
}

test('granted and converted rights authorize writing and agree between admin and member center', () => {
  for (const source of ['admin', 'migration'] as const) {
    const result = withMembershipEntitlements(snapshot, [{ ...entitlement, source }], now)
    const member = membershipSummary(result, now)
    const admin = resolveAdminMembership(result, [], [], undefined, now)
    assert.equal(member.active, true)
    assert.equal(member.source, source)
    assert.equal(admin.source, source)
    assert.equal(member.expiresAt, admin.expiresAt)
    assert.equal(member.remainingDays, 30)
    assert.equal(membershipSummary(result, Date.parse(entitlement.expires_at)).active, false)
  }
})

test('foreign, revoked, future and expired grants never grant access; account suspension wins', () => {
  for (const row of [{ ...entitlement, user_id: 'other' }, { ...entitlement, status: 'revoked' as const },
    { ...entitlement, starts_at: '2026-11-05T12:00:00Z' }, { ...entitlement, expires_at: '2026-11-04T12:00:00Z' }]) {
    assert.equal(membershipSummary(withMembershipEntitlements(snapshot, [row], now), now).active, false)
  }
  const suspended = { ...snapshot, profile: { ...snapshot.profile!, license_status: 'suspended' } }
  assert.equal(membershipSummary(withMembershipEntitlements(suspended, [entitlement], now), now).active, false)
  const longer = { ...entitlement, expires_at: '2026-12-14T12:00:00Z' }
  assert.equal(membershipSummary(withMembershipEntitlements(snapshot, [longer, entitlement], now), now).remainingDays, 40)
})

test('grant API authenticates first, validates inputs, and sends actor and billing scope only from the server', async (t) => {
  const original = { ...process.env }
  Object.assign(process.env, { STRIPE_SECRET_KEY: 'sk_test_grant_fixture', STRIPE_ACCOUNT_ID: 'acct_fixture', VERCEL_ENV: 'development' })
  const writes: unknown[] = []
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    if (req.url === `/auth/v1/admin/users/${userId}`) {
      res.end(JSON.stringify({ id: userId, email: 'member@example.test' }))
      return
    }
    let raw = ''
    for await (const chunk of req) raw += chunk
    writes.push(JSON.parse(raw))
    assert.equal(req.url, '/rest/v1/rpc/admin_grant_membership')
    res.end(JSON.stringify({ id: entitlement.id, expiresAt: entitlement.expires_at }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { process.env = original; server.closeAllConnections(); server.close() })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const service = createClient(`http://127.0.0.1:${address.port}`, 'test-key')
  let allowed = true
  const handler = createMembershipGrantHandler({
    authorize: (async (request: Request) => {
      assert.equal(request.method, 'POST')
      if (!allowed) throw new Response(null, { status: 403 })
      return { service, user: { id: 'actor-admin' } }
    }) as typeof requireAdminService,
    errorResponse: (error) => error instanceof Response ? error : Response.json({}, { status: 500 })
  })
  const body = { userId, days: 30, reason: '服务补偿', requestId: 'ebea9dde-3e51-4d02-8fae-0732f9d8c853' }
  const send = (value: unknown) => handler(new Request('https://example.test/api/admin/memberships', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value)
  }))
  allowed = false
  assert.equal((await send(body)).status, 403)
  allowed = true
  for (const invalid of [{ ...body, days: 0 }, { ...body, days: 1.5 }, { ...body, days: 3651 },
    { ...body, userId: 'unknown' }, { ...body, reason: ' ' }, { ...body, p_actor_user_id: 'attacker' }]) {
    assert.equal((await send(invalid)).status, 400)
  }
  assert.equal(writes.length, 0)
  assert.equal((await send(body)).status, 200)
  assert.deepEqual(writes[0], { p_actor_user_id: 'actor-admin', p_user_id: userId, p_days: 30, p_reason: '服务补偿',
    p_request_id: body.requestId, p_stripe_account_id: 'acct_fixture', p_livemode: false })
})
