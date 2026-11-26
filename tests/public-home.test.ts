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
  assert.deepEqual(sitemap().map(({ url }) => url), [`${origin}/`, `${origin}/pricing`, `${origin}/resources`])
  assert.deepEqual(robots(), {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/', '/dev/'] },
    sitemap: `${origin}/sitemap.xml`
  })
})
