export class NotebookRequestError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message)
  }
}

export async function notebookRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init)
  const data = await response.json().catch(() => null)
  if (!response.ok || !data?.success) {
    throw new NotebookRequestError(data?.message || '请求失败，请重试。', data?.code)
  }
  return data as T
}

export function notebookFetcher<T>(key: readonly [string, string]) {
  return notebookRequest<T>(key[0])
}

export function notebookJson(method: 'POST' | 'PATCH', body: unknown): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }
}

export function notebookErrorMessage(error: unknown, fallback: string) {
  return error instanceof NotebookRequestError ? error.message : fallback
}
