import { withRequestDeadline } from '@/lib/api/transport'

export function createFetchWithTimeout(timeoutMs: number): typeof fetch {
  return (input, init) => withRequestDeadline(
    (signal) => fetch(input, { ...init, signal }),
    timeoutMs,
    init?.signal ?? (input instanceof Request ? input.signal : undefined)
  )
}
