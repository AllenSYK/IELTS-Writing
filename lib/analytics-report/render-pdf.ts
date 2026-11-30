import type { AnalyticsReportPayload, TaskSummaryReport } from './builder'

// Pure TypeScript A4 multi-page PDF 1.4 generator with dual-font run splitting:
// - /F1: Standard Adobe GB1 CJK CIDFont (/STSong-Light + /UniGB-UCS2-H) for crisp Chinese text
// - /F2: Standard /Helvetica for crisp proportional Latin letters, digits, dates, and band scores
// - /F3: Standard /Helvetica-Bold for bold Latin headings & numeric KPIs
// Zero external runtime binaries; verified across macOS Preview/PDFKit, Chrome PDFium, and Acrobat.

const PAGE_W = 595.28
const PAGE_H = 841.89
const MARGIN_X = 48
const TOP_Y = PAGE_H - 52
const BOTTOM_Y = 58
const CONTENT_W = PAGE_W - MARGIN_X * 2

function sanitizePdfText(text: string): string {
  // Replace middle dot U+00B7 (which maps awkwardly in GB1) with clean ASCII pipe/dash
  return text
    .replace(/\u00b7/g, ' | ')
    .replace(/\u2014/g, '-')
    .replace(/\u2013/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201c|\u201d/g, '"')
}

function isAsciiPrintable(code: number): boolean {
  return code >= 0x20 && code <= 0x7e
}

function escapePdfAscii(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

function encodeUtf16BeHex(text: string): string {
  const parts: string[] = []
  for (let i = 0; i < text.length; i++) {
    parts.push(text.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0'))
  }
  return `<${parts.join('')}>`
}

function splitRuns(raw: string): Array<{ ascii: boolean; text: string }> {
  const text = sanitizePdfText(raw)
  const runs: Array<{ ascii: boolean; text: string }> = []
  for (let i = 0; i < text.length; i++) {
    const ascii = isAsciiPrintable(text.charCodeAt(i))
    if (runs.length > 0 && runs[runs.length - 1].ascii === ascii) {
      runs[runs.length - 1].text += text[i]
    } else {
      runs.push({ ascii, text: text[i] })
    }
  }
  return runs
}

function estimateCharWidth(code: number, fontSize: number, bold = false): number {
  if (isAsciiPrintable(code)) {
    const ch = String.fromCharCode(code)
    let factor = 0.52
    if (ch === ' ') factor = 0.28
    else if ('iIlj1!|.,:;\''.includes(ch)) factor = 0.28
    else if ('ftr()[]{}-/'.includes(ch)) factor = 0.34
    else if ('mwMW@%'.includes(ch)) factor = 0.78
    else if (code >= 0x41 && code <= 0x5a) factor = 0.66
    else if (code >= 0x30 && code <= 0x39) factor = 0.56
    return fontSize * factor * (bold ? 1.04 : 1)
  }
  return fontSize * 1.0
}

function estimateTextWidth(raw: string, fontSize: number, bold = false): number {
  const text = sanitizePdfText(raw)
  let total = 0
  for (let i = 0; i < text.length; i++) {
    total += estimateCharWidth(text.charCodeAt(i), fontSize, bold)
  }
  return total
}

function wrapText(raw: string, fontSize: number, maxWidth: number, bold = false): string[] {
  const sanitized = sanitizePdfText(raw).replace(/\r\n?/g, '\n').replace(/\t/g, '  ')
  const paragraphs = sanitized.split('\n')
  const out: string[] = []

  for (const para of paragraphs) {
    if (!para) {
      out.push('')
      continue
    }
    let current = ''
    let width = 0
    for (let i = 0; i < para.length; i++) {
      const ch = para[i]
      const w = estimateCharWidth(para.charCodeAt(i), fontSize, bold)
      if (width + w > maxWidth && current.length > 0) {
        out.push(current.trimEnd())
        current = ch === ' ' ? '' : ch
        width = ch === ' ' ? 0 : w
      } else {
        current += ch
        width += w
      }
    }
    if (current) out.push(current)
  }
  return out
}

function clipTextToWidth(raw: string, fontSize: number, maxWidth: number): string {
  const text = sanitizePdfText(raw)
  if (estimateTextWidth(text, fontSize) <= maxWidth) return text
  const ellipsisW = estimateTextWidth('...', fontSize)
  let out = ''
  let w = 0
  for (let i = 0; i < text.length; i++) {
    const cw = estimateCharWidth(text.charCodeAt(i), fontSize)
    if (w + cw + ellipsisW > maxWidth) break
    out += text[i]
    w += cw
  }
  return `${out}...`
}

class PdfDocumentBuilder {
  private pages: string[][] = [[]]
  private y = TOP_Y

  private get ops(): string[] {
    return this.pages[this.pages.length - 1]
  }

  ensureSpace(needed: number) {
    if (this.y - needed < BOTTOM_Y) {
      this.pages.push([])
      this.y = TOP_Y
    }
  }

  moveDown(delta: number) {
    this.y -= delta
  }

  drawRect(
    x: number,
    yBottom: number,
    w: number,
    h: number,
    fillRgb?: [number, number, number],
    strokeRgb?: [number, number, number],
    lineWidth = 0.7
  ) {
    const ops: string[] = ['q']
    if (fillRgb) ops.push(`${fillRgb[0].toFixed(3)} ${fillRgb[1].toFixed(3)} ${fillRgb[2].toFixed(3)} rg`)
    if (strokeRgb) {
      ops.push(`${lineWidth.toFixed(2)} w`)
      ops.push(`${strokeRgb[0].toFixed(3)} ${strokeRgb[1].toFixed(3)} ${strokeRgb[2].toFixed(3)} RG`)
    }
    ops.push(`${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re`)
    ops.push(fillRgb && strokeRgb ? 'B' : fillRgb ? 'f' : 'S')
    ops.push('Q')
    this.ops.push(ops.join('\n'))
  }

  drawRule(yPos: number, rgb: [number, number, number] = [0.906, 0.894, 0.863], lineWidth = 0.75) {
    this.ops.push(
      `q\n${lineWidth.toFixed(2)} w\n${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} RG\n` +
      `${MARGIN_X.toFixed(2)} ${yPos.toFixed(2)} m ${(PAGE_W - MARGIN_X).toFixed(2)} ${yPos.toFixed(2)} l S\nQ`
    )
  }

  drawTextAt(
    x: number,
    yPos: number,
    text: string,
    fontSize: number,
    rgb: [number, number, number] = [0.078, 0.078, 0.075],
    bold = false
  ) {
    if (!text) return
    const runs = splitRuns(text)
    if (runs.length === 0) return

    const ops: string[] = [
      'BT',
      `${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} rg`,
      `1 0 0 1 ${x.toFixed(2)} ${yPos.toFixed(2)} Tm`
    ]
    const asciiFont = bold ? '/F3' : '/F2'
    for (const run of runs) {
      if (run.ascii) {
        ops.push(`${asciiFont} ${fontSize.toFixed(1)} Tf`)
        ops.push(`(${escapePdfAscii(run.text)}) Tj`)
      } else {
        ops.push(`/F1 ${fontSize.toFixed(1)} Tf`)
        ops.push(`${encodeUtf16BeHex(run.text)} Tj`)
      }
    }
    ops.push('ET')
    this.ops.push(ops.join('\n'))
  }

  addParagraph(
    text: string,
    options: {
      fontSize?: number
      lineHeight?: number
      indent?: number
      rgb?: [number, number, number]
      spaceAfter?: number
      bold?: boolean
    } = {}
  ) {
    const fontSize = options.fontSize ?? 10
    const lineHeight = options.lineHeight ?? fontSize * 1.55
    const indent = options.indent ?? 0
    const rgb = options.rgb ?? [0.078, 0.078, 0.075]
    const lines = wrapText(text, fontSize, CONTENT_W - indent, options.bold)

    for (const line of lines) {
      this.ensureSpace(lineHeight + 2)
      this.y -= fontSize
      if (line) this.drawTextAt(MARGIN_X + indent, this.y, line, fontSize, rgb, options.bold)
      this.y -= lineHeight - fontSize
    }
    if (options.spaceAfter) this.y -= options.spaceAfter
  }

  addSectionTitle(title: string) {
    this.ensureSpace(34)
    this.y -= 8
    this.drawRect(MARGIN_X, this.y - 12, 3, 13, [0.776, 0.380, 0.247])
    this.drawTextAt(MARGIN_X + 10, this.y - 10, title, 12, [0.078, 0.078, 0.075], true)
    this.y -= 17
    this.drawRule(this.y, [0.906, 0.894, 0.863], 0.7)
    this.y -= 8
  }

  addKpiGrid(items: Array<{ label: string; value: string; note: string }>) {
    const cardH = 56
    this.ensureSpace(cardH + 12)
    const gap = 10
    const cardW = (CONTENT_W - gap * (items.length - 1)) / items.length
    const bottomY = this.y - cardH

    items.forEach((item, index) => {
      const x = MARGIN_X + index * (cardW + gap)
      this.drawRect(x, bottomY, cardW, cardH, [0.980, 0.976, 0.961], [0.871, 0.859, 0.820], 0.7)
      this.drawTextAt(x + 10, bottomY + cardH - 15, clipTextToWidth(item.label, 8.4, cardW - 18), 8.4, [0.416, 0.408, 0.384])
      const valFont = item.value.length > 6 ? 12.5 : 15.5
      this.drawTextAt(x + 10, bottomY + cardH - 35, clipTextToWidth(item.value, valFont, cardW - 18), valFont, [0.078, 0.078, 0.075], true)
      this.drawTextAt(x + 10, bottomY + 8, clipTextToWidth(item.note, 7.8, cardW - 18), 7.8, [0.322, 0.318, 0.306])
    })

    this.y = bottomY - 12
  }

  addTable(headers: string[], rows: string[][], colWidths: number[]) {
    const rowH = 21
    this.ensureSpace(rowH * 2 + 6)

    const drawHeader = () => {
      const bottomY = this.y - rowH
      this.drawRect(MARGIN_X, bottomY, CONTENT_W, rowH, [0.961, 0.957, 0.933], [0.871, 0.859, 0.820], 0.6)
      let x = MARGIN_X + 7
      headers.forEach((header, idx) => {
        this.drawTextAt(x, bottomY + 7, clipTextToWidth(header, 8.6, colWidths[idx] - 12), 8.6, [0.220, 0.216, 0.204], true)
        x += colWidths[idx]
      })
      this.y = bottomY
    }

    drawHeader()

    for (const row of rows) {
      if (this.y - rowH < BOTTOM_Y) {
        this.pages.push([])
        this.y = TOP_Y
        drawHeader()
      }
      const bottomY = this.y - rowH
      this.drawRect(MARGIN_X, bottomY, CONTENT_W, rowH, undefined, [0.906, 0.894, 0.863], 0.45)
      let x = MARGIN_X + 7
      row.forEach((cell, idx) => {
        const clipped = clipTextToWidth(cell, 8.6, colWidths[idx] - 12)
        this.drawTextAt(x, bottomY + 7, clipped, 8.6, [0.078, 0.078, 0.075])
        x += colWidths[idx]
      })
      this.y = bottomY
    }

    this.y -= 10
  }

  private renderFooterTextOps(x: number, yPos: number, text: string, fontSize: number): string {
    const runs = splitRuns(text)
    const ops: string[] = [
      'BT',
      '0.416 0.408 0.384 rg',
      `1 0 0 1 ${x.toFixed(2)} ${yPos.toFixed(2)} Tm`
    ]
    for (const run of runs) {
      if (run.ascii) {
        ops.push(`/F2 ${fontSize.toFixed(1)} Tf`)
        ops.push(`(${escapePdfAscii(run.text)}) Tj`)
      } else {
        ops.push(`/F1 ${fontSize.toFixed(1)} Tf`)
        ops.push(`${encodeUtf16BeHex(run.text)} Tj`)
      }
    }
    ops.push('ET')
    return ops.join('\n')
  }

  build(footerBrand: string): Uint8Array {
    const totalPages = this.pages.length
    const pageStreams = this.pages.map((ops, pageIdx) => {
      const pageLabel = `第 ${pageIdx + 1} / ${totalPages} 页`
      const pageLabelW = estimateTextWidth(pageLabel, 8.2)
      const footerOps: string[] = [
        `q\n0.5 w\n0.906 0.894 0.863 RG\n${MARGIN_X.toFixed(2)} 42 m ${(PAGE_W - MARGIN_X).toFixed(2)} 42 l S\nQ`,
        this.renderFooterTextOps(MARGIN_X, 28, footerBrand, 8.2),
        this.renderFooterTextOps(PAGE_W - MARGIN_X - pageLabelW, 28, pageLabel, 8.2)
      ]
      return [...ops, ...footerOps].join('\n')
    })

    // PDF object layout:
    // 1: Catalog
    // 2: Pages
    // 3: /F1 Type0 CJK Font (/STSong-Light)
    // 4: CIDFontType0 (/STSong-Light)
    // 5: FontDescriptor
    // 6: /F2 Type1 /Helvetica
    // 7: /F3 Type1 /Helvetica-Bold
    // 8..: Pairs of (Page object, Content stream object)
    const objects: string[] = []
    const pageObjectIds: number[] = []
    for (let i = 0; i < pageStreams.length; i++) {
      pageObjectIds.push(8 + i * 2)
    }

    objects.push('<< /Type /Catalog /Pages 2 0 R >>')
    objects.push(`<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjectIds.length} >>`)
    objects.push('<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [4 0 R] >>')
    objects.push(
      '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light ' +
      '/CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> ' +
      '/FontDescriptor 5 0 R /DW 1000 >>'
    )
    objects.push(
      '<< /Type /FontDescriptor /FontName /STSong-Light /Flags 4 ' +
      '/FontBBox [-250 -143 1000 857] /ItalicAngle 0 /Ascent 857 /Descent -143 /CapHeight 857 /StemV 80 >>'
    )
    objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
    objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')

    pageStreams.forEach((streamText, idx) => {
      const pageId = 8 + idx * 2
      const contentId = pageId + 1
      const streamBytes = Buffer.byteLength(streamText, 'utf8')
      objects.push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W.toFixed(2)} ${PAGE_H.toFixed(2)}] ` +
        `/Resources << /Font << /F1 3 0 R /F2 6 0 R /F3 7 0 R >> >> /Contents ${contentId} 0 R >>`
      )
      objects.push(`<< /Length ${streamBytes} >>\nstream\n${streamText}\nendstream`)
    })

    const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'binary')]
    const offsets: number[] = [0]
    let byteCursor = chunks[0].length

    objects.forEach((body, index) => {
      const objId = index + 1
      offsets.push(byteCursor)
      const serialized = Buffer.from(`${objId} 0 obj\n${body}\nendobj\n`, 'utf8')
      chunks.push(serialized)
      byteCursor += serialized.length
    })

    const xrefOffset = byteCursor
    const xrefLines = ['xref', `0 ${objects.length + 1}`, '0000000000 65535 f ']
    for (let i = 1; i <= objects.length; i++) {
      xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n `)
    }
    const trailer =
      `${xrefLines.join('\n')}\n` +
      `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n` +
      `startxref\n${xrefOffset}\n%%EOF\n`
    chunks.push(Buffer.from(trailer, 'utf8'))

    return new Uint8Array(Buffer.concat(chunks))
  }
}

function fmtBand(value: number | null): string {
  return value === null ? '-' : value.toFixed(1)
}

function addTaskBlock(doc: PdfDocumentBuilder, task: TaskSummaryReport) {
  doc.addParagraph(
    `${task.taskLabel}  |  历史 ${task.essayCount} 篇  |  周期 ${task.selectedCount} 篇  |  均分 ${fmtBand(task.averageBand)}  |  最近 ${fmtBand(task.latestBand)}  |  最高 ${fmtBand(task.highestBand)}`,
    { fontSize: 9.4, spaceAfter: 4 }
  )
  doc.addTable(
    ['评分维度', '代码', '当前均分'],
    task.criteria.map((c) => [c.label, c.code, fmtBand(c.average)]),
    [335, 80, CONTENT_W - 415]
  )
  if (task.typeBreakdown.length > 0) {
    doc.addTable(
      [`${task.taskLabel} 题型与图表表现`, '练习篇数', '均分'],
      task.typeBreakdown.slice(0, 8).map((item) => [item.type, `${item.count} 篇`, item.average.toFixed(1)]),
      [335, 80, CONTENT_W - 415]
    )
  }
}

export function renderAnalyticsReportPdf(report: AnalyticsReportPayload): Uint8Array {
  const doc = new PdfDocumentBuilder()

  // Warm brand masthead matching Antigravity homepage palette (#faf9f5 canvas, #c6613f accent)
  doc.drawRect(MARGIN_X, TOP_Y - 58, CONTENT_W, 58, [0.980, 0.976, 0.961], [0.871, 0.859, 0.820], 0.8)
  doc.drawRect(MARGIN_X, TOP_Y - 58, CONTENT_W, 3.2, [0.776, 0.380, 0.247])
  doc.drawTextAt(MARGIN_X + 14, TOP_Y - 23, `${report.brandTitle}  |  ${report.reportTitle}`, 14, [0.078, 0.078, 0.075], true)
  doc.drawTextAt(
    MARGIN_X + 14,
    TOP_Y - 41,
    `统计周期：${report.rangeLabel}   |   生成时间：${report.generatedAtBeijing}`,
    8.6,
    [0.322, 0.318, 0.306]
  )
  doc.moveDown(72)

  doc.addKpiGrid([
    {
      label: '当前 Writing 水平',
      value: fmtBand(report.summary.overallBand),
      note: `累计 ${report.summary.totalGradedEssays} 篇有效批改`
    },
    {
      label: '目标分数',
      value: report.summary.targetBand.toFixed(1),
      note: report.summary.gapToTarget === null
        ? '完成评分后计算分差'
        : report.summary.gapToTarget > 0 ? `距目标还差 ${report.summary.gapToTarget.toFixed(1)} 分` : '已达成目标分数'
    },
    {
      label: '近 14 天变化',
      value: report.summary.delta14d === null ? '-' : `${report.summary.delta14d > 0 ? '+' : ''}${report.summary.delta14d.toFixed(1)}`,
      note: report.summary.stageLabel
    },
    {
      label: '目标考试日期',
      value: report.summary.examDate ?? '未设置',
      note: report.summary.daysToExam !== null ? `剩余 ${report.summary.daysToExam} 天` : `完整模考 ${report.summary.mockCount} 次`
    }
  ])

  doc.addSectionTitle('1. Task 1 与 Task 2 评分表现与四项细分')
  addTaskBlock(doc, report.task1)
  addTaskBlock(doc, report.task2)

  const combinedTrend = [
    ...report.task1.trend.map((pt) => ({ ...pt, task: 'Task 1' })),
    ...report.task2.trend.map((pt) => ({ ...pt, task: 'Task 2' }))
  ].sort((a, b) => a.date.localeCompare(b.date))

  doc.addSectionTitle('2. 周期分数趋势（按北京时间自然日）')
  if (combinedTrend.length > 0) {
    doc.addTable(
      ['日期 (北京时间)', '任务', '当日篇数', '当日均分'],
      combinedTrend.slice(-14).map((pt) => [pt.date, pt.task, `${pt.count} 篇`, pt.average.toFixed(1)]),
      [170, 110, 100, CONTENT_W - 380]
    )
  } else {
    doc.addParagraph('所选时间范围内暂无已评分趋势记录，完成写作批改后将自动绘制趋势节点。', {
      fontSize: 9.4,
      rgb: [0.322, 0.318, 0.306],
      spaceAfter: 8
    })
  }

  doc.addSectionTitle('3. 当前优先提升技能')
  if (report.prioritySkills.length > 0) {
    doc.addTable(
      ['技能名称', '适用任务', '掌握度', '状态'],
      report.prioritySkills.map((s) => [s.label, s.task === 'task1' ? 'Task 1' : 'Task 2', `${s.masteryPercent}%`, s.statusLabel]),
      [255, 80, 75, CONTENT_W - 410]
    )
  } else {
    doc.addParagraph('暂无待提升技能评估，完成正式写作或专项训练后将自动生成薄弱项排序。', {
      fontSize: 9.4,
      rgb: [0.322, 0.318, 0.306],
      spaceAfter: 8
    })
  }

  doc.addSectionTitle('4. 高频错题与复习状态')
  if (report.errorPatterns.length > 0) {
    doc.addTable(
      ['错题模式', '分类', '累计次数', '复习状态', '最近出现'],
      report.errorPatterns.map((e) => [e.title, e.categoryLabel, `${e.occurrences} 次`, e.statusLabel, e.lastSeenDate]),
      [205, 80, 68, 70, CONTENT_W - 423]
    )
  } else {
    doc.addParagraph('当前错题本暂无高频错题记录。', {
      fontSize: 9.4,
      rgb: [0.322, 0.318, 0.306],
      spaceAfter: 8
    })
  }

  doc.addSectionTitle('5. 学习规划执行与近期评分作文')
  doc.addParagraph(
    report.studyPlan.configured
      ? `计划节奏：每周 ${report.studyPlan.sessionsPerWeek} 次，每次约 ${report.studyPlan.minutesPerSession} 分钟 | 本周完成：${report.studyPlan.weeklyCompleted} / ${report.studyPlan.weeklyScheduled} 项 | 今日剩余：${report.studyPlan.todayRemainingMinutes} 分钟`
      : '当前尚未设定学习规划节奏，可在“学习规划”中设置目标分数、考试日期及每周学习日。',
    { fontSize: 9.4, spaceAfter: 6 }
  )

  if (report.recentEssays.length > 0) {
    doc.addTable(
      ['提交日期', '类型', '题目名称', '分数'],
      report.recentEssays.map((e) => [e.date, e.taskLabel, e.title, e.band]),
      [96, 74, 265, CONTENT_W - 435]
    )
  }

  doc.addSectionTitle('6. 下一阶段行动建议')
  for (const [idx, rec] of report.recommendations.entries()) {
    doc.addParagraph(`${idx + 1}. ${rec}`, { fontSize: 9.5, lineHeight: 15.5, spaceAfter: 4 })
  }

  doc.addSectionTitle('7. 数据说明与范围声明')
  doc.addParagraph(report.completenessNote, { fontSize: 9, lineHeight: 14.5, rgb: [0.322, 0.318, 0.306], spaceAfter: 4 })
  doc.addParagraph(report.disclaimer, { fontSize: 8.8, lineHeight: 14, rgb: [0.416, 0.408, 0.384], spaceAfter: 4 })

  return doc.build(`${report.brandTitle} | 学习分析报告 (${report.generatedDateKey})`)
}
