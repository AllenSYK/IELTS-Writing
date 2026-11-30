'use client'

import Link from 'next/link'

export function PrintReportToolbar({ range }: { range: string }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        marginBottom: 16
      }}
      className="no-print"
    >
      <Link href="/analytics" className="ds-btn ds-btn-ghost ds-btn-sm">
        返回学习分析
      </Link>
      <div style={{ display: 'flex', gap: 8 }}>
        <a
          href={`/api/analytics/export?format=pdf&range=${encodeURIComponent(range)}`}
          className="ds-btn ds-btn-secondary ds-btn-sm"
        >
          下载 PDF
        </a>
        <button type="button" className="ds-btn ds-btn-primary ds-btn-sm" onClick={() => window.print()}>
          打印 / 另存为 PDF
        </button>
      </div>
      <style>{`@media print { .no-print { display: none !important; } body { background: #fff !important; } }`}</style>
    </div>
  )
}
