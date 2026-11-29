import QRCode from 'qrcode'
import { BRAND_NAME, BRAND_LOGO_SRC, SITE_ORIGIN } from '@/lib/brand'
import type { ShareCard } from '@/lib/share-cards'

export const shareCardWidth = 1080
export const shareCardHeight = 1440

function brandLogo() {
  const logo = new Image()
  logo.src = BRAND_LOGO_SRC.replace('-128.', '-256.')
  return logo.decode().then(() => logo)
}

const scoreLabel = (band: number) => band.toFixed(2).replace(/0$/, '').replace(/\.0$/, '')

export async function renderShareCard(card: ShareCard) {
  const canvas = document.createElement('canvas')
  canvas.width = shareCardWidth
  canvas.height = shareCardHeight
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法生成图片。')
  const [logo] = await Promise.all([brandLogo(), document.fonts.load('500 28px Inter')])

  context.fillStyle = '#F5F2EA'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = '#FFFCF5'
  context.beginPath()
  context.roundRect(48, 48, 984, 1344, 52)
  context.fill()
  context.drawImage(logo, 114, 108, 88, 88)

  const ink = '#231E1A'
  const muted = '#64564D'
  const accent = '#9C452C'
  function write(value: string, x: number, y: number, size: number, color = ink, serif = false) {
    context!.fillStyle = color
    context!.font = `500 ${size}px ${serif ? 'Georgia, "Songti SC", serif' : 'Inter, "PingFang SC", "Microsoft YaHei", sans-serif'}`
    context!.fillText(value, x, y, 830)
  }

  write(BRAND_NAME, 228, 163, 42)
  write('IELTS WRITING', 114, 282, 26, muted)
  write(card.kind === 'score' ? `${card.task} 成绩` : `${card.task} 写作趋势`, 114, 366, 51, ink, true)

  if (card.kind === 'score') {
    write('Overall', 114, 479, 36, muted)
    write(scoreLabel(card.band), 101, 711, 228, accent, true)
    card.scores.forEach(({ label, band }, index) => {
      const x = 118 + index * (card.scores.length <= 2 ? 300 : 208)
      write(label, x, 824, 28, muted)
      write(scoreLabel(band), x, 897, 52, ink, true)
    })
    write(card.date, 114, 1044, 32, muted)
  } else {
    const first = card.points[0]
    const last = card.points[card.points.length - 1]
    write(`${first.date} – ${last.date}`, 114, 441, 32, muted)
    write('起始', 115, 539, 34, muted)
    write(scoreLabel(first.band), 113, 638, 92, ink, true)
    write('近期', 561, 539, 34, muted)
    write(scoreLabel(last.band), 557, 638, 92, accent, true)
    const from = Date.parse(first.date)
    const span = Date.parse(last.date) - from
    context.lineWidth = 2
    for (const band of [0, 3, 6, 9]) {
      const y = 1003 - band * 29
      write(String(band), 115, y + 7, 22, muted)
      context.strokeStyle = '#E4DBD1'
      context.beginPath()
      context.moveTo(166, y)
      context.lineTo(962, y)
      context.stroke()
    }
    const positions = card.points.map((point) => [166 + ((Date.parse(point.date) - from) / span) * 796, 1003 - point.band * 29])
    context.beginPath()
    positions.forEach(([x, y], index) => index === 0 ? context.moveTo(x, y) : context.lineTo(x, y))
    context.strokeStyle = accent
    context.lineWidth = 5
    context.lineJoin = 'round'
    context.stroke()
    for (const [x, y] of positions) {
      context.beginPath()
      context.arc(x, y, 5, 0, 2 * Math.PI)
      context.fillStyle = accent
      context.fill()
    }
  }

  context.strokeStyle = '#E4DBD1'
  context.lineWidth = 2
  context.beginPath()
  context.moveTo(114, 1099)
  context.lineTo(966, 1099)
  context.stroke()
  write('AI 模拟评分', 114, 1213, 30, muted)
  write(new URL(SITE_ORIGIN).host, 114, 1275, 36)
  const qr = document.createElement('canvas')
  // Choose an integer module size and keep the standard four-module quiet zone.
  await QRCode.toCanvas(qr, SITE_ORIGIN, { scale: 6, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#231E1A', light: '#FFFFFF' } })
  context.drawImage(qr, 966 - qr.width, 1139)
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(
    (blob) => blob ? resolve(blob) : reject(new Error('无法导出 PNG。')), 'image/png'
  ))
}
