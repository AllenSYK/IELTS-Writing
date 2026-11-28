import { z } from 'zod'

const decimal = z.string().trim().regex(/^\d{1,10}(\.\d{1,16})?$/)
const UTC = z.string().datetime({ offset: true })
const tier = z.enum(['pro', 'max', 'ultra'])
const id = z.string().uuid()
const evidence = z.string().trim().regex(/^[A-Za-z0-9_.:/-]{1,180}$/)
const fee = z.union([z.object({ amount: decimal }), z.object({ rate: decimal, fixed: decimal, fx: decimal })])
const inputs = z.object({
  price: decimal, infrastructure: decimal, risk: decimal, margin: decimal, tax: decimal,
  days: decimal, budget: decimal, qrBonus: decimal, five: decimal, daily: decimal, weekly: decimal,
  stripeFee: fee, qrFee: fee, includeStandard: z.boolean().default(false)
})

export const quotaChangeSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('preview'), inputs, effectiveAt: UTC.optional() }),
  z.object({ action: z.literal('draft'), tier, inputs }),
  z.object({ action: z.literal('publish'), versionId: id, effectiveAt: UTC.optional() }),
  z.object({ action: z.literal('rollback'), versionId: id, effectiveAt: UTC.optional() }),
  z.object({ action: z.literal('model_bound'), versionId: id, extraCny: decimal, evidence }),
  z.object({ action: z.literal('marketing_wallet'), budgetCny: decimal }),
  z.object({ action: z.literal('record_period'), fact: z.object({
    userId: id, source: z.enum(['stripe', 'stripe_payment']), sourceId: z.string().regex(/^[A-Za-z0-9_]{1,128}$/),
    startsAt: UTC, endsAt: UTC, orderedAt: UTC, tier, channel: z.enum(['stripe', 'qr']),
    revenueCny: decimal.optional(), paymentFeeCny: decimal.optional(), refundedCny: decimal.optional(), evidence
  }) })
])
export type QuotaInputs = z.infer<typeof inputs>
