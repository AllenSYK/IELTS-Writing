import { handleFeedbackThread } from '@/lib/feedback-thread-api'

type Context = { params: Promise<{ id: string }> }

export async function GET(request: Request, { params }: Context) {
  return handleFeedbackThread(request, (await params).id, false)
}

export const POST = GET
