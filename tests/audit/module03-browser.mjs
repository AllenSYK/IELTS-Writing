import assert from 'node:assert/strict'

export const memberQuotaFixture = {
  state: 'metered',
  windows: {
    five: { usedPercent: 100, recoversAt: '2026-11-28T18:00:00.000Z' },
    daily: { usedPercent: 65, recoversAt: null },
    weekly: { usedPercent: 22, recoversAt: null },
    period: { usedPercent: 7, recoversAt: null }
  },
  periodEndsAt: '2026-12-01T12:00:00.000Z',
  remainingCny: '76.5000',
  overrun: false
}

export async function verifyQuotaSidebar({ browser, appOrigin, cookie, output }) {
  const checks = []
  assert.equal((await fetch(appOrigin + '/api/user/ai-quota')).status, 401)
  for (const hasTouch of [false, true]) {
    const context = await browser.newContext({
      viewport: hasTouch ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      hasTouch, isMobile: hasTouch, timezoneId: 'Europe/London'
    })
    await context.addCookies([{ name: 'sb-127-auth-token', value: cookie, url: appOrigin }])
    const response = await context.request.get(appOrigin + '/api/user/ai-quota')
    assert.equal(response.status(), 200)
    const data = await response.json()
    assert.deepEqual(Object.keys(data).sort(), ['periodEndsAt', 'state', 'windows'])
    assert.deepEqual(data.windows, memberQuotaFixture.windows)
    const page = await context.newPage()
    await page.goto(appOrigin + '/practice')
    if (hasTouch) await page.getByRole('button', { name: /展开主导航/ }).first().tap()
    const ring = page.getByRole('button', { name: /会员额度/ }).filter({ visible: true }).last()
    await ring.locator('svg .ds-usage-value').first().waitFor()
    if (hasTouch) await ring.tap()
    else await ring.hover()
    const tip = page.getByRole('region', { name: '会员额度明细' }).filter({ hasText: '5 小时' }).filter({ visible: true }).last()
    await tip.waitFor()
    assert.match(await tip.textContent(), /5 小时已用 100%/)
    assert.match(await tip.textContent(), /18:00/)
    assert.match(await tip.textContent(), /24 小时已用 65%/)
    const bounds = await tip.boundingBox()
    assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.width < 260)
    await page.screenshot({ path: `${output}/quota-${hasTouch ? 'mobile' : 'desktop'}.png` })
    if (!hasTouch) {
      await ring.focus()
      await page.keyboard.press('Escape')
      await tip.waitFor({ state: 'hidden' })
      await page.waitForFunction(() => document.activeElement?.getAttribute('aria-expanded') === 'false')
      await page.keyboard.press('Enter')
      await tip.waitFor()
    }
    await context.close()
    checks.push(hasTouch ? '390px tap with visible recovery' : 'desktop hover, accurate UTC conversion, Escape and Enter')
  }
  return checks
}
