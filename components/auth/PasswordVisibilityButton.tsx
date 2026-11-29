'use client'

import { Eye, EyeOff } from 'lucide-react'

export function PasswordVisibilityButton({ shown, onToggle, controls, disabled }: {
  shown: boolean
  onToggle: () => void
  controls: string
  disabled?: boolean
}) {
  return <button className="auth-icon-button" type="button" onClick={onToggle} disabled={disabled}
    aria-label="显示密码" aria-pressed={shown} aria-controls={controls}>
    {shown ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
  </button>
}
