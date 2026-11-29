import { Textarea } from '@/components/ui/controls'
import type { ComponentPropsWithRef } from 'react'

export function WritingTextArea(props: Omit<ComponentPropsWithRef<'textarea'>, 'className'>) {
  return <Textarea className="editor-textarea" {...props} />
}
