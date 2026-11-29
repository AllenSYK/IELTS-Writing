import type { ComponentPropsWithRef } from 'react'

export function WritingTextArea(props: Omit<ComponentPropsWithRef<'textarea'>, 'className'>) {
  return <textarea className="editor-textarea" {...props} />
}
