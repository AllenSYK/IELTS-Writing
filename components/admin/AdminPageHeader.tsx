import type { ReactNode } from 'react'
import { PageHeading } from '@/components/ui/layout'

export function AdminPageHeader({ title, description, actions }: {
  title: string
  description?: string
  actions?: ReactNode
}) {
  return <PageHeading title={title} description={description} actions={actions} className="admin-shared-heading" />
}
