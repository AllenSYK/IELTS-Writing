'use client'

import Link from 'next/link'
import { useId, useState, type ComponentProps, type FormEvent } from 'react'
import useSWR from 'swr'
import { AdminError, formatAdminDate } from '@/components/admin/AdminUI'
import { Button, Input, Select } from '@/components/ui/controls'
import { AdminApiError, adminJsonFetcher } from '@/lib/admin/fetch-json'
import type { QuotaInputs } from '@/lib/ai-quota-admin'
import styles from './quota.module.css'

const endpoint = '/api/admin/ai-quota'
const fields = [
  ['price', '售价 P（元）'], ['infrastructure', '基础设施 B（元）'], ['risk', '退款风险准备 R（元）'],
  ['margin', '贡献利润率 M（0–1）'], ['tax', '税费 T（元）'], ['days', '测算周期 D（天）'],
  ['budget', '基础周期预算 Q（元）'], ['qrBonus', '扫码加成比例', '0.05'],
  ['five', '5 小时系数', '0.75'], ['daily', '24 小时系数', '1.5'], ['weekly', '7 天系数', '8.4']
] as const
const totals = [
  ['revenue', '已对账收入'], ['fees', '已对账支付费'], ['refunds', '已登记退款'], ['risk', '退款风险准备'],
  ['issued', '已发额度最高成本'], ['configured', '按配置计算的成本'], ['reconciled', '供应商对账成本'],
  ['reserved', '当前预留'], ['contribution', '贡献利润']
] as const
type Tier = 'pro' | 'max' | 'ultra'
const policyStates = { draft: '草稿', scheduled: '待生效', effective: '已生效' }
type Preview = { safe: number; qrSafe: number; budget: number; qrBudget: number; five: number; daily: number;
  weekly: number; mockGrading: number | null; mockPreparation: number | null; mockGradingEstimate?: number | null; mockPreparationEstimate?: number | null; publishable: boolean }
type Snapshot = {
  policies: Array<{ id: string; tier: Tier; inputs: QuotaInputs; effective_at: string | null; state: keyof typeof policyStates }>
  models: Array<{ id: string; label: string; version: number; extraCny: string | null }>
  wallets: Array<{ id: string; budget: string; committed: string }>
  totals: Record<typeof totals[number][0], string | null>
    & { outstanding: number; missingFees: number; missingRevenue: number; missingPolicy: number }
  breakdown: Array<{ user_id: string | null; feature: string; model: string; cost_owner: string; cost: string; calls: number }>
  overruns: Array<{ id: string; user_id: string | null; model: string; cost: string; started_at: string }>
}

function Field({ label, ...props }: ComponentProps<typeof Input> & { label: string }) {
  const id = useId()
  return <label htmlFor={id} className={styles.field}>{label}{props.required ? ' *' : ''}
    <Input {...props} id={id} pattern={props.inputMode === 'decimal' ? '[0-9]{1,10}([.][0-9]{1,16})?' : props.pattern} />
  </label>
}

function FeeFields({ name, label }: {name: string; label: string}) {
  const [mode, setMode] = useState('amount')
  return <fieldset className={styles.grid}>
    <legend>{label}</legend>
    <label className={styles.field}>计算方式<Select name={`${name}Mode`} value={mode} onChange={(event) => setMode(event.target.value)}>
      <option value="amount">直接填写金额</option>
      <option value="rate">比例、固定费和汇率</option>
    </Select></label>
    {mode === 'amount' ? <Field label="支付费（元）" name={`${name}Amount`} inputMode="decimal" required /> : <>
      <Field label="比例（0–1）" name={`${name}Rate`} inputMode="decimal" required />
      <Field label="固定费（原币）" name={`${name}Fixed`} inputMode="decimal" required />
      <Field label="原币兑人民币汇率" name={`${name}Fx`} inputMode="decimal" required />
    </>}
  </fieldset>
}

function timeInUTC(value: string) {
  return value ? new Date(`${value}Z`).toISOString() : undefined
}

export function AdminQuotaPanel() {
  const { data, error, mutate } = useSWR<Snapshot>(endpoint, adminJsonFetcher)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')
  const [pending, setPending] = useState(false)
  const [effectiveAt, setEffectiveAt] = useState('')

  async function change(payload: unknown, success: string) {
    if (pending) return
    setPending(true)
    setFailure('')
    setMessage('')
    try {
      const response = await adminJsonFetcher<{ preview?: Preview }>(endpoint, {
        method: 'POST', body: JSON.stringify(payload), headers: { 'Content-Type': 'application/json' }
      })
      if (response?.preview) setPreview(response.preview)
      setMessage(success)
      if (success) await mutate()
    } catch (error) {
      setFailure(error instanceof AdminApiError ? error.message : '暂时无法提交，请重试。')
    } finally {
      setPending(false)
    }
  }

  function policy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const read = (key: string) => String(data.get(key) ?? '')
    const fee = (name: string) => read(`${name}Mode`) === 'rate'
      ? { rate: read(`${name}Rate`), fixed: read(`${name}Fixed`), fx: read(`${name}Fx`) }
      : { amount: read(`${name}Amount`) }
    const inputs = { ...Object.fromEntries(fields.map(([key]) => [key, read(key)])),
      stripeFee: fee('stripeFee'), qrFee: fee('qrFee'), includeStandard: data.has('includeStandard') }
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') ?? 'preview'
    setPreview(null)
    void change({ action, tier: read('tier'), inputs, effectiveAt: timeInUTC(effectiveAt) }, action === 'draft' ? '草稿已保存。' : '')
  }

  function submitFacts(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const read = (key: string) => String(data.get(key) ?? '')
    void change({ action: 'record_period', fact: {
      userId: read('userId'), source: read('source'), sourceId: read('sourceId'), tier: read('tier'), channel: read('channel'),
      evidence: read('evidence'), startsAt: timeInUTC(read('startsAt')), endsAt: timeInUTC(read('endsAt')),
      orderedAt: timeInUTC(read('orderedAt')), revenueCny: read('revenueCny') || undefined,
      paymentFeeCny: read('paymentFeeCny') || undefined, refundedCny: read('refundedCny') || undefined
    } }, '订单周期已核对。')
  }

  if (error) return <AdminError message="暂时无法读取成本与会员额度。" onRetry={() => void mutate()} />
  if (!data) return <p role="status">正在读取成本与会员额度…</p>

  return <main className={styles.page}>
    <header><h1>成本与会员额度</h1><Link href="/admin/models">返回模型配置</Link></header>
    <p role="status">{message}</p>
    {failure && <div role="alert" className={styles.error}>{failure}</div>}

    <section aria-labelledby="quota-policy">
      <h2 id="quota-policy">额度版本</h2>
      <form method="post" action={endpoint} aria-labelledby="quota-policy" onSubmit={policy}>
        <div className={styles.grid}>
          <label className={styles.field}>会员档位<Select name="tier"><option>pro</option><option>max</option><option>ultra</option></Select></label>
          {fields.map(([key, label, initial]) => <Field key={key} label={label} name={key} defaultValue={initial} inputMode="decimal" required />)}
        </div>
        <label className={styles.inline}><input name="includeStandard" type="checkbox" />将此 Pro 版本用于生效后下单的现有 Standard 商品</label>
        <FeeFields name="stripeFee" label="普通 Stripe 支付费" />
        <FeeFields name="qrFee" label="扫码支付费" />
        <div className={styles.actions}><Button type="submit" value="preview" disabled={pending}>预览</Button>
          <Button type="submit" value="draft" disabled={pending}>保存草稿</Button></div>
      </form>
      {preview && <div role="status" className={styles.preview}>
        <p>{preview.publishable ? '通过发布校验' : '当前条件下无法发布'}</p>
        <p>常规安全上限 ¥{preview.safe}，扫码安全上限 ¥{preview.qrSafe}，扫码预算 ¥{preview.qrBudget}</p>
        <p>5 小时 ¥{preview.five} · 24 小时 ¥{preview.daily} · 7 天 ¥{preview.weekly}</p>
        <p>完整模考准备预留 {preview.mockPreparation ?? '待模型核验'}，完整模考批改预留 {preview.mockGrading ?? '待模型核验'}</p>
        {preview.mockGradingEstimate != null && preview.mockPreparationEstimate != null && <p>
          按本次成本测算，本期约可准备 {preview.mockPreparationEstimate} 次或批改 {preview.mockGradingEstimate} 次完整模考。
        </p>}
      </div>}
      <Field label="生效时间（UTC，留空立即生效）" type="datetime-local" value={effectiveAt} onChange={(event) => setEffectiveAt(event.target.value)} />
      <ul className={styles.rows}>
        {data.policies.map((item) => <li key={item.id}>
          <span>{item.tier.toUpperCase()} · ¥{item.inputs.budget} · {policyStates[item.state]}{item.effective_at ? ` · ${formatAdminDate(item.effective_at)}` : ''}</span>
          {item.state !== 'scheduled' && <Button disabled={pending} onClick={() =>
            void change({ action: item.effective_at ? 'rollback' : 'publish', versionId: item.id, effectiveAt: timeInUTC(effectiveAt) },
              item.effective_at ? '历史配置已复制为新版本。' : '版本已发布。')
          }>{item.effective_at ? '作为新版本回滚' : '发布'}</Button>}
        </li>)}
      </ul>
    </section>

    <section aria-labelledby="quota-bounds">
      <h2 id="quota-bounds">模型成本上界</h2>
      <p>核对该版本供应商输入、输出、图片、推理计量和附加费，按每次调用登记可验证的最高附加费。</p>
      <form method="post" action={endpoint} aria-labelledby="quota-bounds" onSubmit={(event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        void change({ action: 'model_bound', versionId: form.get('versionId'), extraCny: form.get('extraCny'),
          evidence: form.get('evidence') }, '模型版本成本上界已核验。')
      }}>
        <div className={styles.grid}>
          <label className={styles.field}>模型版本<Select name="versionId" required>
            <option value="">请选择模型版本</option>
            {data.models.map((model) => <option key={model.id} value={model.id} disabled={model.extraCny !== null}>{model.label} · v{model.version}{model.extraCny !== null ? ' · 已核验' : ''}</option>)}
          </Select></label>
          <Field label="每次最高附加费（元）" name="extraCny" inputMode="decimal" required />
          <Field label="核验凭证编号" name="evidence" maxLength={180} required />
        </div>
        <Button type="submit" disabled={pending}>核验</Button>
      </form>
    </section>

    <section aria-labelledby="quota-orders">
      <h2 id="quota-orders">订单周期与费用对账</h2>
      <form method="post" action={endpoint} aria-labelledby="quota-orders" onSubmit={submitFacts}>
        <div className={styles.grid}>
          <Field label="账号 ID" name="userId" required />
          <Field label="Stripe 订阅或 Checkout ID" name="sourceId" required />
          <label className={styles.field}>订单来源<Select name="source"><option value="stripe">订阅</option><option value="stripe_payment">预付</option></Select></label>
          <label className={styles.field}>档位<Select name="tier"><option>pro</option><option>max</option><option>ultra</option></Select></label>
          <label className={styles.field}>渠道<Select name="channel"><option value="stripe">普通 Stripe</option><option value="qr">扫码</option></Select></label>
          {([['startsAt', '周期开始'], ['endsAt', '周期结束'], ['orderedAt', '订单确认或创建']] as const).map(([name, label]) =>
            <Field key={name} label={`${label}（UTC）`} name={name} type="datetime-local" step="1" required />)}
          <Field label="实际收入（元）" name="revenueCny" inputMode="decimal" />
          <Field label="实际支付费（元）" name="paymentFeeCny" inputMode="decimal" />
          <Field label="实际退款（元）" name="refundedCny" inputMode="decimal" />
          <Field label="官方账单凭证编号" name="evidence" maxLength={180} required />
        </div>
        <Button type="submit" disabled={pending}>保存对账</Button>
      </form>
    </section>

    <section aria-labelledby="quota-marketing">
      <h2 id="quota-marketing">邀请营销预算</h2>
      <form method="post" action={endpoint} aria-labelledby="quota-marketing" onSubmit={(event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        void change({ action: 'marketing_wallet', budgetCny: form.get('budgetCny') }, '营销预算已创建。')
      }}>
        <Field label="预算（元）" name="budgetCny" inputMode="decimal" required />
        <Button type="submit" disabled={pending}>创建预算</Button>
      </form>
      <ul className={styles.rows}>{data.wallets.map((wallet) => <li key={wallet.id}>
        <span>{wallet.id}</span><span>已承诺 ¥{wallet.committed} / ¥{wallet.budget}</span>
      </li>)}</ul>
    </section>

    <section aria-labelledby="quota-finance">
      <h2 id="quota-finance">经营分析 · 最近 30 天</h2>
      <dl className={styles.grid}>{totals.map(([key, label]) => <div key={key}><dt>{label}</dt>
        <dd>{data.totals[key] === null ? '待对账' : `¥${data.totals[key]}`}</dd></div>)}</dl>
      <p>待核对收入 {data.totals.missingRevenue} 笔 · 支付费 {data.totals.missingFees} 笔 · 历史无预算版本 {data.totals.missingPolicy} 笔 · 供应商调用 {data.totals.outstanding} 笔</p>
      {!!data.overruns.length && <>
        <h3>超预留异常</h3><Link href="/admin/models">打开供应商对账</Link>
        <ul className={styles.rows}>{data.overruns.map((entry) => <li key={entry.id}>
          <span>{entry.id} · {entry.model}</span><span>¥{entry.cost} · {formatAdminDate(entry.started_at)}</span>
        </li>)}</ul>
      </>}
      <div className={styles.scroll}><table>
        <caption>按账号、业务和模型汇总（最高 100 项）</caption>
        <thead><tr><th scope="col">账号</th><th scope="col">业务</th><th scope="col">模型</th><th scope="col">归属</th><th scope="col">调用</th><th scope="col">成本（元）</th></tr></thead>
        <tbody>{data.breakdown.map((row) => <tr key={JSON.stringify([row.user_id, row.feature, row.model, row.cost_owner])}>
          <td>{row.user_id ?? '已删除'}</td><td>{row.feature}</td><td>{row.model}</td>
          <td>{row.cost_owner === 'member' ? '会员' : '运营'}</td><td>{row.calls}</td><td>{row.cost}</td>
        </tr>)}</tbody>
      </table></div>
    </section>
  </main>
}
