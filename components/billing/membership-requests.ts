export async function readMembershipResponse<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null)
  if (!response.ok || body?.success === false || !body) throw new Error(body?.message || '暂时无法完成，请重试。')
  return body
}
