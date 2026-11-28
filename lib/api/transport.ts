export async function withRequestDeadline<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  upstream?: AbortSignal | null
): Promise<T> {
  upstream?.throwIfAborted()
  const controller = new AbortController()
  const forwardAbort = () => controller.abort(upstream?.reason)
  upstream?.addEventListener('abort', forwardAbort, { once: true })
  const timer = setTimeout(() => {
    controller.abort(new DOMException('Request timed out', 'TimeoutError'))
  }, timeoutMs)

  try {
    return await operation(controller.signal)
  } finally {
    clearTimeout(timer)
    upstream?.removeEventListener('abort', forwardAbort)
  }
}
