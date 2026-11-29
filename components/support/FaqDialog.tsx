'use client'

import { Button } from '@/components/ui/controls'
import { CenteredDialog } from '@/components/ui/CenteredDialog'
import { Icon } from '@/components/app-ui'
import type { SupportFaq } from '@/lib/support-feedback'

export function FaqDialog({
  faq,
  open,
  onClose,
  onUseFeedback
}: {
  faq: SupportFaq | null
  open: boolean
  onClose: () => void
  onUseFeedback: (faq: SupportFaq) => void
}) {
  if (!faq) return null

  return (
    <CenteredDialog
      open={open}
      title={faq.title}
      description="解决方案"
      className="faq-dialog"
      bodyClassName="faq-dialog-scroll"
      onClose={onClose}
      footer={
        <>
          {faq.actions.map((action) => action.kind === 'feedback' ? (
            <Button key={action.label} variant="primary" type="button" onClick={() => onUseFeedback(faq)}>
              <Icon name="send" size={18} />
              {action.label}
            </Button>
          ) : action.href ? (
            <a key={action.label} className="ds-button ds-button--secondary" href={action.href}>
              {action.label}
            </a>
          ) : null)}
          <Button variant="secondary" type="button" onClick={onClose}>
            关闭
          </Button>
        </>
      }
    >
      <div className="faq-dialog-title-row">
        <span className="faq-dialog-icon">
          <Icon name="contact_support" size={22} />
        </span>
        <span className="task-badge">{faq.category}</span>
      </div>
      <ol className="faq-steps">
        {faq.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </CenteredDialog>
  )
}
