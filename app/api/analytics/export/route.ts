import { z } from 'zod'
import { json } from '@/lib/http'
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server'
import { getCurrentSupabaseUser } from '@/lib/web-license/auth'
import { buildAnalyticsReportPayload, type AnalyticsRange } from '@/lib/analytics-report/builder'
import { renderAnalyticsReportTxt } from '@/lib/analytics-report/render-txt'
import { renderAnalyticsReportPdf } from '@/lib/analytics-report/render-pdf'

export const maxDuration = 60

const ExportQuerySchema = z.object({
  format: z.enum(['pdf', 'txt']).default('pdf'),
  range: z.enum(['7', '14', '30', 'all']).default('14')
})

export async function GET(request: Request) {
  const user = await getCurrentSupabaseUser()
  if (!user) {
    return json({ message: '请先登录后再导出学习分析报告。' }, { status: 401 })
  }

  const params = Object.fromEntries(new URL(request.url).searchParams)
  const parsed = ExportQuerySchema.safeParse(params)
  if (!parsed.success) {
    return json({ message: '导出参数无效，请选择 PDF 或 TXT 格式。' }, { status: 400 })
  }

  const { format, range } = parsed.data
  try {
    const db = createSupabaseServiceRoleClient()
    const learnerLabel = user.email ? user.email.replace(/(^[^@]{2})[^@]*/, '$1***') : '当前学习者'
    const payload = await buildAnalyticsReportPayload(db, user.id, {
      range: range as AnalyticsRange,
      learnerLabel
    })

    const filenameBase = `ielts-learning-analytics-${payload.generatedDateKey}-${range}`

    if (format === 'txt') {
      const txt = renderAnalyticsReportTxt(payload)
      const body = Buffer.from('\uFEFF' + txt, 'utf8')
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filenameBase}.txt"; filename*=UTF-8''${encodeURIComponent(`空与梦学习分析报告-${payload.generatedDateKey}.txt`)}`,
          'Content-Length': String(body.length),
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff'
        }
      })
    }

    const pdfBytes = renderAnalyticsReportPdf(payload)
    return new Response(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filenameBase}.pdf"; filename*=UTF-8''${encodeURIComponent(`空与梦学习分析报告-${payload.generatedDateKey}.pdf`)}`,
        'Content-Length': String(pdfBytes.byteLength),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff'
      }
    })
  } catch (error) {
    const code = error instanceof Error ? error.message : ''
    if (code === 'PGRST202' || code === '42883') {
      return json({ message: '学习分析数据尚未就绪，请稍后重试。' }, { status: 503 })
    }
    console.error('[analytics-export]', error)
    return json({ message: '报告导出失败，请稍后重试。' }, { status: 500 })
  }
}
