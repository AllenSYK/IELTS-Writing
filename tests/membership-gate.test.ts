import assert from 'node:assert/strict'
import test from 'node:test'
import { loginDestination, membershipGateHref, resolveAuthRedirect } from '@/lib/auth/route-access'
import { stripePaymentUrl } from '@/lib/billing/client-navigation'

const features = ['/practice', '/study-plan', '/study-plan/errors', '/analytics', '/write/task2', '/result/print/example', '/ielts/past-papers']

test('unpaid and expired users enter full-screen pricing from the paid features; members keep their workspace', () => {
  for (const pathname of features) {
    const gate = resolveAuthRedirect({ pathname, isAuthenticated: true, role: 'user', licenseActive: false })
    assert.ok(gate, pathname)
    assert.ok(gate.startsWith('/pricing'), pathname)
    assert.equal(resolveAuthRedirect({ pathname: new URL(gate, 'https://local.invalid').pathname, isAuthenticated: true, role: 'user', licenseActive: false }), null, 'gate must not redirect to itself')
  }
  for (const pathname of features) assert.equal(resolveAuthRedirect({ pathname, isAuthenticated: true, role: 'user', licenseActive: true }), null)
  for (const pathname of ['/billing','/billing/invitations','/history','/result']) {
    assert.equal(resolveAuthRedirect({ pathname, isAuthenticated: true, role: 'user', licenseActive: false }), null)
    assert.equal(resolveAuthRedirect({ pathname, isAuthenticated: false }), `/login?next=${encodeURIComponent(pathname)}`)
  }
})

test('anonymous visitors must sign in while legal, payment information and signed-in support remain reachable', () => {
  for (const pathname of features) assert.equal(resolveAuthRedirect({ pathname, isAuthenticated: false }), `/login?next=${encodeURIComponent(pathname)}`)
  for (const pathname of ['/', '/pricing', '/terms', '/privacy']) {
    for (const isAuthenticated of [true, false]) assert.equal(resolveAuthRedirect({ pathname, isAuthenticated, licenseActive: false }), null)
  }
  assert.equal(resolveAuthRedirect({ pathname: '/support', isAuthenticated: true, licenseActive: false }), null)
  assert.equal(resolveAuthRedirect({ pathname: '/settings', isAuthenticated: true, licenseActive: false }), null)
  assert.equal(resolveAuthRedirect({ pathname: '/settings', isAuthenticated: false }), '/login?next=%2Fsettings')
  assert.equal(loginDestination('/pricing', '/settings'), '/settings')
  assert.equal(resolveAuthRedirect({ pathname: '/support', isAuthenticated: false }), '/login?next=%2Fsupport')
})

test('payment returns preserve only the outcome and safe learning destination, without granting access', () => {
  assert.equal(membershipGateHref('/billing', '?checkout=success&session_id=untrusted&next=%2Fpractice'), '/pricing?next=%2Fpractice&checkout=success')
  assert.equal(membershipGateHref('/billing', '?checkout=canceled&next=https%3A%2F%2Fevil.test'), '/pricing?checkout=canceled')
  assert.equal(membershipGateHref('/billing', '?checkout=paid&next=%2Fadmin'), '/pricing')
  assert.equal(resolveAuthRedirect({ pathname: '/billing', search: '?checkout=success', isAuthenticated: true, licenseActive: false }), null)
  assert.equal(membershipGateHref('/write/task2', '?topic=test'), '/pricing?next=%2Fwrite%2Ftask2%3Ftopic%3Dtest')
})

test('login destinations prioritize account role and membership over user-supplied next', () => {
  assert.equal(loginDestination('/admin', '/practice'), '/admin')
  assert.equal(loginDestination('/pricing', '/practice'), '/pricing?next=%2Fpractice')
  assert.equal(loginDestination('/pricing', '/billing'), '/billing')
  assert.equal(loginDestination('/pricing', '//evil.test'), '/pricing')
  assert.equal(loginDestination('/practice', '/history'), '/history')
  assert.equal(resolveAuthRedirect({ pathname: '/login', isAuthenticated: true, role: 'user', licenseActive: false }), '/pricing')
})

test('admin access and explicit user preview continue to use the existing admin boundary', () => {
  assert.equal(resolveAuthRedirect({ pathname: '/practice', isAuthenticated: true, role: 'admin', licenseActive: false }), '/admin')
  assert.equal(resolveAuthRedirect({ pathname: '/practice', isAuthenticated: true, role: 'admin', licenseActive: false, adminPreview: true }), null)
  assert.equal(resolveAuthRedirect({ pathname: '/admin', isAuthenticated: true, role: 'user', licenseActive: true }), '/admin/login?reason=not_admin')
})

test('checkout navigation rejects unrelated hosts, credentials and non-HTTPS URLs', () => {
  for (const value of ['https://evil.test', 'https://checkout.stripe.com.evil.test', 'http://checkout.stripe.com', 'javascript:alert(1)', 'https://user:secret@checkout.stripe.com']) assert.throws(() => stripePaymentUrl(value))
  assert.equal(stripePaymentUrl('https://checkout.stripe.com/c/pay/session'), 'https://checkout.stripe.com/c/pay/session')
  assert.equal(stripePaymentUrl('https://billing.stripe.com/session'), 'https://billing.stripe.com/session')
})
