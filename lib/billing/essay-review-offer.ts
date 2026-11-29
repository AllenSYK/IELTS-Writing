export const essayReviewOffer = {
  name: '单次作文批改付款测试',
  amount: 500,
  currency: 'gbp',
  path: '/pricing/essay-review'
} as const

export const essayReviewMetadata = { application: 'ielts-writing', service: 'essay_review' } as const

export const essayReviewPrice = new Intl.NumberFormat('en-GB', {
  style: 'currency',
  currency: essayReviewOffer.currency
}).format(essayReviewOffer.amount / 100)
