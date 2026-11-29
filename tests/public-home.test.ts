import assert from 'node:assert/strict'
import test from 'node:test'
import robots from '@/app/robots'
import sitemap from '@/app/sitemap'
import { resolveAuthRedirect } from '@/lib/auth/route-access'

test('the homepage is public for visitors, members, and accounts awaiting activation', () => {
  const pathname = '/'
  assert.equal(resolveAuthRedirect({ pathname, isAuthenticated: false }), null)
  assert.equal(resolveAuthRedirect({ pathname, isAuthenticated: true, licenseActive: false }), null)
  assert.equal(resolveAuthRedirect({ pathname, isAuthenticated: true, licenseActive: true }), null)
  assert.equal(resolveAuthRedirect({ pathname, isAuthenticated: true, role: 'admin' }), null)
})

test('crawl discovery uses production URLs for the public product pages', () => {
  const origin = 'https://www.ieltswriting.online'
  assert.deepEqual(sitemap().map(({ url }) => url), ['/', '/pricing', '/terms', '/privacy'].map((path) => origin + path))
  assert.deepEqual(robots(), {
    rules: {
      userAgent: ['*', 'Googlebot', 'Bingbot', 'Baiduspider', 'OAI-SearchBot', 'Claude-SearchBot', 'Kimi-SearchBot', 'Kimi-User'],
      allow: '/',
      disallow: ['/api', '/dev', '/admin', '/ielts', '/write', '/result', '/history', '/analytics', '/study-plan', '/billing', '/settings']
    },
    sitemap: `${origin}/sitemap.xml`
  })
})
