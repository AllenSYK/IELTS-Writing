'use client'

import { Button } from '@/components/ui/controls'
import './styles/design-tokens.css'
import './styles/theme.css'
import './styles/design-components.css'
import { useEffect } from 'react'

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error('[global-error]', {
      message: error.message,
      digest: error.digest,
      name: error.name
    })
  }, [error])

  return (
    <html lang="zh-CN">
      <body style={{
        margin: 0,
        display: 'grid',
        placeItems: 'center',
        minHeight: '100dvh',
        background: 'var(--ds-canvas)',
        color: 'var(--ds-ink)',
        fontFamily: 'var(--font-ui)'
      }}>
        <main className="ds-state" role="alert" style={{ padding: 'var(--space-6)' }}>
          <h1>页面加载失败</h1>
          <p>可以重试加载，或返回首页。</p>
          <div className="ui-inline-row">
            <Button onClick={reset}>重试</Button>
            <a className="ds-button ds-button--secondary" href="/dashboard">返回首页</a>
          </div>
          {error.digest && <p>错误编号 {error.digest}</p>}
        </main>
      </body>
    </html>
  )
}
