import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export async function loadVisualQuestions() {
  const { task1Questions } = await import('../../lib/ielts-questions.ts')
  const { fallbackTask1Questions } = await import('../../lib/task1-fallback-questions.ts')
  const byKind = new Map()
  for (const question of fallbackTask1Questions) {
    const questionType = question.chartType === 'line_graph' ? 'line_chart' : question.chartType
    if (byKind.has(questionType)) continue
    byKind.set(questionType, {
      id: question.id,
      taskType: 'task1',
      trainingType: 'academic',
      title: question.title,
      promptLead: question.prompt,
      promptDetail: question.instructions,
      durationMinutes: 20,
      wordTarget: 150,
      questionType,
      chartSpec: question.chartSpec,
      processSpec: question.processSpec,
      mapSpec: question.mapSpec
    })
  }
  return new Map([...byKind, ...task1Questions.filter(({ image }) => image).map((question) => [question.id, question])])
}

export function visualReportId(id) {
  const hex = createHash('sha256').update(id).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

const devices = { desktop: [1440, 1000], tablet: [834, 1100], mobile: [390, 844] }
const pageReady = {
  '/practice': '.mode-grid',
  '/analytics': '.analytics-header',
  '/history': '.history-toolbar, .history-main .empty-state',
  '/ielts/past-papers': '.studio-question-bank, .analytics-main:has(.filter-select), .analytics-main:has(.empty-state)',
  '/study-plan': '.study-plan-header, .study-plan-page h2',
  '/study-plan/errors': '[aria-label="错题列表"]',
  '/settings': '.result-main button',
  '/billing': '#membership-status-title'
}
const publicRoutes = ['/', '/login', '/register', '/forgot-password', '/pricing', '/pricing/essay-review', '/resources', '/terms', '/privacy', '/admin/login']
const learningRoutes = ['/practice', '/support', '/ielts/past-papers', '/study-plan', '/study-plan/errors', '/history', '/analytics', '/billing', '/settings']

export async function captureUi({ browser, frontend, testDevice, recordId, directory, visualQuestions }) {
  await mkdir(directory, { recursive: true })
  const manifest = {}
  const navigate = async (page, route) => {
    try {
      return await page.goto(frontend + route, { waitUntil: 'domcontentloaded' })
    } catch (error) {
      if (!String(error).includes('ERR_ABORTED')) throw error
      return page.goto(frontend + route, { waitUntil: 'domcontentloaded' })
    }
  }
  const capturePage = async (page, route, name) => {
    const response = await navigate(page, route)
    assert.ok(response?.ok(), `${route} returned ${response?.status()}`)
    assert.equal(new URL(page.url()).pathname, route.split('?')[0], `${route} redirected`)
    const content = route.startsWith('/write/') ? '.editor-textarea'
      : route.startsWith('/result') ? '.result-score-value'
        : pageReady[route] ?? 'main, .admin-login-root'
    await page.locator(content).first().waitFor()
    if (route.startsWith('/write/mock')) await waitForChart(page.locator('.exam-graph-frame').first())
    await page.evaluate(() => document.fonts.ready)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    if (overflow > 1) console.log(`OVERFLOW ${name}: ${overflow}px`)
    await page.screenshot({ path: join(directory, `${name}.png`), animations: 'disabled' })
  }
  const waitForChart = async (frame) => {
    await frame.locator('.task1-visual-content > :not(.task1-visual-loading), img').first().waitFor()
    await frame.locator('.recharts-responsive-container').evaluateAll(async (containers) => {
      for (const container of containers) {
        for (let attempt = 0; !container.querySelector('svg') && attempt < 90; attempt++) {
          await new Promise((resolve) => requestAnimationFrame(resolve))
        }
      }
    })
    await frame.locator('img').evaluateAll((images) => Promise.all(images.map((image) => image.decode())))
    await frame.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  }

  const captureChart = async (page, route, name) => {
    await navigate(page, route)
    const frame = page.locator(name.includes('-t1-ac-') ? '.exam-graph-frame:has(img)' : '.exam-graph-frame').first()
    await waitForChart(frame)
    await page.evaluate(() => document.fonts.ready)
    const geometry = await frame.evaluate((element) => {
      const { width, height } = element.getBoundingClientRect()
      const properties = ['font-family', 'font-size', 'font-weight', 'line-height', 'color', 'fill', 'stroke', 'stroke-width', 'background-color', 'border-color', 'border-width', 'padding', 'border-radius']
      const styles = [element, ...element.querySelectorAll('*')].map((node) => {
        const style = getComputedStyle(node)
        return [node.tagName, ...properties.map((property) => style.getPropertyValue(property))]
      })
      return { width, height, styles }
    })
    assert.ok(geometry.width > 0 && geometry.height > 0, `${name} must be visible`)

    // Give the screenshot enough vertical room for a whole figure. The
    // responsive width, chart dimensions, and device media settings stay fixed.
    const viewport = page.viewportSize()
    const expanded = geometry.height + 256 > viewport.height
    if (expanded) await page.setViewportSize({ width: viewport.width, height: Math.ceil(geometry.height) + 256 })
    const isolation = await page.addStyleTag({ content: `
      .sidebar, .app-header, .exam-topbar, nextjs-portal, .toast-stack, .toast-region {
        visibility: hidden !important;
      }
    ` })
    await waitForChart(frame)
    const captureBox = await frame.boundingBox()
    assert.equal(captureBox.width, geometry.width, `${name} width after expanding the viewport`)
    assert.equal(captureBox.height, geometry.height, `${name} height after expanding the viewport`)
    await frame.scrollIntoViewIfNeeded()
    await frame.evaluate((element) => {
      element.style.position = 'relative'
      const { x, y } = element.getBoundingClientRect()
      element.style.left = `${Math.round(x) - x}px`
      element.style.top = `${Math.round(y) - y}px`
    })
    const png = await frame.screenshot({ path: join(directory, `${name}.png`), animations: 'disabled' })
    await isolation.evaluate((element) => element.remove())
    if (expanded) await page.setViewportSize(viewport)
    manifest[name] = {
      width: geometry.width,
      height: geometry.height,
      styles: createHash('sha256').update(JSON.stringify(geometry.styles)).digest('hex'),
      png: createHash('sha256').update(png).digest('hex')
    }
  }

  for (const [device, [width, height]] of Object.entries(devices)) {
    const options = { viewport: { width, height }, reducedMotion: 'reduce' }
    const page = await testDevice(options)
    if (!process.env.UI_CHARTS_ONLY) {
      const anon = await browser.newPage(options)
      for (const route of publicRoutes) await capturePage(anon, route, `${device}-page-${route.slice(1).replaceAll('/', '-') || 'home'}`)
      await anon.close()
      for (const route of learningRoutes) await capturePage(page, route, `${device}-page-${route.slice(1).replaceAll('/', '-')}`)
      await capturePage(page, '/result?id=' + recordId, `${device}-page-result`)
      await capturePage(page, '/write/task2?studyPlanTaskId=adaptive-task2', `${device}-page-write-task2`)
      await capturePage(page, '/write/mock?studyPlanTaskId=mock-line_chart', `${device}-page-write-mock`)
    }
    for (const [question, { image }] of visualQuestions) {
      const writeRoute = image ? `/write/task1?record=${visualReportId(question)}` : `/write/task1?studyPlanTaskId=${question}`
      await captureChart(page, writeRoute, `${device}-editor-${question}`)
      await captureChart(page, `/result?id=${visualReportId(question)}`, `${device}-report-${question}`)
    }
    await captureChart(page, '/write/mock?studyPlanTaskId=mock-line_chart', `${device}-mock-line_chart`)
    await page.context().close()
    console.log(`Captured ${device} Task 1 visuals`)
  }

  await writeFile(join(directory, 'task1-manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  if (process.env.UI_COMPARE_TO) await compareTask1Visuals(browser, process.env.UI_COMPARE_TO, directory)
}

export async function compareTask1Visuals(browser, baseline, directory) {
  const readManifest = async (root) => JSON.parse(await readFile(join(root, 'task1-manifest.json'), 'utf8'))
  const [expected, actual] = await Promise.all([readManifest(baseline), readManifest(directory)])
  assert.deepEqual(Object.keys(actual), Object.keys(expected))

  const comparisonPage = await browser.newPage()
  const rasterDifferences = []
  try {
    for (const [name, chart] of Object.entries(actual)) {
      const original = expected[name]
      assert.equal(chart.width, original.width, `${name} width`)
      assert.equal(chart.height, original.height, `${name} height`)
      assert.equal(chart.styles, original.styles, `${name} computed typography, colors, and chart styles`)
      if (chart.png === original.png) continue

      const files = await Promise.all([baseline, directory].map((root) => readFile(join(root, `${name}.png`))))
      const difference = await comparisonPage.evaluate(async (encoded) => {
        const frames = await Promise.all(encoded.map(async (base64) => {
          const png = await fetch(`data:image/png;base64,${base64}`).then((response) => response.blob())
          const bitmap = await createImageBitmap(png)
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
          const context = canvas.getContext('2d')
          context.drawImage(bitmap, 0, 0)
          bitmap.close()
          return context.getImageData(0, 0, canvas.width, canvas.height)
        }))
        const [before, after] = frames
        if (before.width !== after.width || before.height !== after.height) return null

        let pixels = 0
        let maxChannelDelta = 0
        for (let offset = 0; offset < before.data.length; offset += 4) {
          const delta = Math.max(
            Math.abs(before.data[offset] - after.data[offset]),
            Math.abs(before.data[offset + 1] - after.data[offset + 1]),
            Math.abs(before.data[offset + 2] - after.data[offset + 2]),
            Math.abs(before.data[offset + 3] - after.data[offset + 3])
          )
          if (delta > 0) pixels++
          maxChannelDelta = Math.max(maxChannelDelta, delta)
        }
        return { pixels, maxChannelDelta, total: before.width * before.height }
      }, files.map((file) => file.toString('base64')))

      // Chromium can quantize a few antialiased font and SVG edge pixels
      // differently on repeat captures, even with the same computed styles.
      assert.ok(difference && difference.pixels / difference.total <= 0.002 && difference.maxChannelDelta <= 16,
        `${name} raster mismatch: ${JSON.stringify(difference)}`)
      rasterDifferences.push({ name, ...difference })
    }
  } finally {
    await comparisonPage.close()
  }
  const count = Object.keys(actual).length
  await writeFile(join(directory, 'task1-comparison.json'), JSON.stringify({
    captures: count, exactPngMatches: count - rasterDifferences.length, rasterDifferences
  }, null, 2) + '\n')
  console.log(`PASS ${count} Task 1 captures matched dimensions and computed styles. ${count - rasterDifferences.length} were pixel-identical and ${rasterDifferences.length} differed only within raster tolerance.`)
}
