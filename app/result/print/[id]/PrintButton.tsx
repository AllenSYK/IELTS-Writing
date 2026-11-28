'use client'

import { Button } from '@/components/ui/controls'

export function PrintButton() {
  return <Button onClick={() => window.print()}>打印或保存为 PDF</Button>
}
