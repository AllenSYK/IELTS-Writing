export const feedbackStatuses = ['pending', 'reviewing', 'awaiting_user', 'resolved', 'closed'] as const
export const feedbackStatusLabels = {
  pending: '待处理', reviewing: '处理中', awaiting_user: '等待补充', resolved: '已解决', closed: '已关闭'
}
export type FeedbackStatus = typeof feedbackStatuses[number]

export type FeedbackEvent = {
  id: string
  actor_role: 'user' | 'admin'
  created_at: string
  message: string | null
  status: FeedbackStatus | null
}
export type FeedbackThreadData = {
  ticket: {
    id: string
    message: string
    status: FeedbackStatus
    resolution_note: string | null
    created_at: string
    handled_at: string | null
  }
  events: FeedbackEvent[]
}
