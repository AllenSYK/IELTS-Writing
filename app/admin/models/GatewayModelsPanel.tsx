'use client'

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import useSWR from 'swr'
import { Button, Checkbox, Input, Select } from '@/components/ui/controls'
import { AdminError, formatAdminDate } from '@/components/admin/AdminUI'
import { AdminApiError, adminJsonFetcher } from '@/lib/admin/fetch-json'
import {
  AI_FEATURES, BindableAiFeatures, type AiAdminSnapshot, type AiModelBinding,
  type AiModelDefinition, type AiModelVersion, type AiReconciliationItem
} from '@/lib/ai-gateway-settings'
import styles from './gateway-models.module.css'

const endpoint = '/api/admin/models/gateway'
const initialDefinition: AiModelDefinition = {
  displayName: '', provider: '', endpoint: '', model: '', enabled: true,
  inputPrice: '', outputPrice: '', maxInputTokens: 128_000, maxOutputTokens: 10_000,
  timeoutMs: 60_000, maxRetries: 1, streamUsage: true, jsonMode: true,
  outputParameter: 'max_tokens', thinking: 'provider_default'
}
const textFields = [
  ['displayName', '显示名称', 'text', 120],
  ['provider', '供应商', 'text', 80],
  ['endpoint', 'API 端点 (HTTPS)', 'url', 500],
  ['model', '实际 Model ID', 'text', 160],
  ['inputPrice', '输入价 (人民币 / 百万 Token)', 'text', 23],
  ['outputPrice', '输出价 (人民币 / 百万 Token)', 'text', 23]
] as const
const numberFields = [
  ['maxInputTokens', '最大输入 Token', 1, 10_000_000],
  ['maxOutputTokens', '最大输出 Token', 1, 200_000],
  ['timeoutMs', '单次超时 (毫秒)', 100, 240_000],
  ['maxRetries', '最大重试次数', 0, 3]
] as const

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return <div className={styles.field}><label htmlFor={id}>{label}</label>{children(id)}</div>
}
function activation(values: FormData) {
  const utc = values.get('effectiveAt')
  return typeof utc === 'string' && utc ? new Date(`${utc}Z`).toISOString() : undefined
}
function ActivationField({ name }: { name: string }) {
  return <Field label={`${name} (UTC，可选，留空立即生效)`}>
    {(id) => <Input id={id} name="effectiveAt" type="datetime-local" />}
  </Field>
}
function pending(future: string | null) {
  return Boolean(future && new Date(future).getTime() > Date.now())
}
function versionLabel(version: AiModelVersion) {
  if (version.cancelledAt) return '已取消'
  if (!version.effectiveAt) return '草稿'
  return pending(version.effectiveAt) ? '待生效' : '已发布'
}
function newestByIdentity(versions: AiModelVersion[]) {
  return [...new Map([...versions].reverse().map((version) => [version.modelId, version])).values()]
}

export function GatewayModelsPanel() {
  const { data, error: loadError, mutate } = useSWR<AiAdminSnapshot>(endpoint, adminJsonFetcher, {
    revalidateOnFocus: false
  })
  const [selectedId, setSelectedId] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [notice, setNotice] = useState('')
  const alert = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (problem) alert.current?.focus() }, [problem])
  if (loadError) return <div className="admin-panel">
    <AdminError message={loadError instanceof AdminApiError ? loadError.message : '无法读取模型网关。'}
      onRetry={() => void mutate()} />
  </div>
  if (!data) return <p>正在加载模型网关…</p>

  const latest = newestByIdentity(data.models)
  const selected = latest.find((model) => model.modelId === selectedId)
  const selectedHistory = data.models.filter((model) => model.modelId === selectedId)
  const published = latest.filter((model) => data.models.some((version) =>
    version.modelId === model.modelId && version.effectiveAt && !version.cancelledAt))

  async function submit(input: Record<string, unknown>, success: string) {
    setBusy(true)
    setProblem('')
    setNotice('')
    try {
      const result = await adminJsonFetcher<{ id?: string; latencyMs?: number }>(endpoint, {
        method: 'POST', body: JSON.stringify(input)
      })
      const snapshot = await mutate()
      setNotice(result.latencyMs === undefined ? success : `连接测试通过，用时 ${result.latencyMs} 毫秒。`)
      return { ...result, snapshot }
    } catch (error) {
      setProblem(error instanceof AdminApiError ? error.message : '操作未完成，请重试。')
      return null
    } finally {
      setBusy(false)
    }
  }

  async function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const model = {
      ...Object.fromEntries(textFields.map(([key]) => [key, values.get(key)])),
      ...Object.fromEntries(numberFields.map(([key]) => [key, Number(values.get(key))])),
      enabled: values.has('enabled'),
      streamUsage: values.has('streamUsage'),
      jsonMode: values.has('jsonMode'),
      outputParameter: values.get('outputParameter'),
      thinking: values.get('thinking')
    }
    const result = await submit({
      action: 'draft', model, modelId: selected?.modelId, expectedVersionId: selected?.versionId,
      apiKey: values.get('apiKey')
    }, '草稿已保存。')
    if (!result) return
    const saved = result.snapshot?.models.find((version) => version.versionId === result.id)
    if (saved) setSelectedId(saved.modelId)
    form.reset()
  }

  function changeBinding(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const feature = values.get('feature')
    const latestBinding = data?.bindings.find((binding) => binding.feature === feature && !binding.cancelledAt)
    void submit({
      action: 'bind', feature, modelId: values.get('modelId'), effectiveAt: activation(values),
      expectedBindingId: latestBinding?.id
    }, '业务绑定已保存。')
  }

  return <div className={styles.layout}>
    <div className={styles.feedback}>
      <p role="status">{notice}</p>
      {problem && <p ref={alert} role="alert" tabIndex={-1}>{problem}</p>}
    </div>
    <section className="admin-panel">
      <h2 id="gateway-models-heading">模型与版本</h2>
      <Field label="要编辑的模型">{(id) => <Select id={id} name="model-selection" value={selectedId} disabled={busy}
        onChange={(event) => setSelectedId(event.target.value)}>
        <option value="">新建模型</option>
        {latest.map((model) => <option key={model.modelId} value={model.modelId}>{model.displayName} · {model.model}</option>)}
      </Select>}</Field>
      <form key={selected?.versionId ?? 'new'} method="post" action={endpoint} onSubmit={saveDraft} aria-labelledby="gateway-models-heading">
        <fieldset disabled={busy} className={styles.fields}>
          <legend>模型草稿</legend>
          {textFields.map(([key, label, type, length]) => {
            const price = key === 'inputPrice' || key === 'outputPrice'
            return <Field key={key} label={label}>{(id) => <Input id={id} name={key} type={type} maxLength={length}
              pattern={price ? '[0-9]{1,12}(\\.[0-9]{1,10})?' : undefined}
              inputMode={price ? 'decimal' : undefined} required defaultValue={(selected ?? initialDefinition)[key]}
              spellCheck={false} autoCapitalize="none" />}</Field>
          })}
          <Field label="API 密钥">{(id) => <Input id={id} name="apiKey" type="password" autoComplete="off"
            required={!selected} maxLength={4096} aria-describedby="gateway-key-hint" />}</Field>
          <p id="gateway-key-hint" className={styles.hint}>
            {selected?.keyConfigured ? '已配置 ••••••••。留空复用密钥，更换 API 端点时请输入新密钥。' : '保存后会加密存储。'}
          </p>
          {numberFields.map(([key, label, min, max]) => <Field key={key} label={label}>
            {(id) => <Input id={id} name={key} type="number" required min={min} max={max} defaultValue={(selected ?? initialDefinition)[key]} />}
          </Field>)}
          <Field label="输出上限参数">{(id) => <Select id={id} name="outputParameter" defaultValue={(selected ?? initialDefinition).outputParameter}>
            <option value="max_tokens">max_tokens</option><option value="max_completion_tokens">max_completion_tokens</option>
          </Select>}</Field>
          <Field label="推理参数">{(id) => <Select id={id} name="thinking" defaultValue={(selected ?? initialDefinition).thinking}>
            <option value="provider_default">供应商默认</option><option value="disabled">关闭 enable_thinking</option>
            <option value="enabled">开启 enable_thinking</option>
          </Select>}</Field>
          <div className={styles.actions}>
            <Checkbox name="enabled" defaultChecked={(selected ?? initialDefinition).enabled}>启用</Checkbox>
            <Checkbox name="streamUsage" defaultChecked={(selected ?? initialDefinition).streamUsage}>请求流式用量</Checkbox>
            <Checkbox name="jsonMode" defaultChecked={(selected ?? initialDefinition).jsonMode}>使用 JSON 模式参数</Checkbox>
          </div>
          <div className={styles.actions}><Button type="submit">保存新草稿</Button></div>
        </fieldset>
      </form>
      {selectedHistory.length > 0 && <div className={styles.history}>
        <h3>版本记录</h3>
        {selectedHistory.map((version) => <details key={version.versionId} className={styles.record}>
          <summary>版本 {version.version} · {versionLabel(version)} · {version.model}</summary>
          <p>{version.displayName} · {version.provider} · 输入 ¥{version.inputPrice} / 输出 ¥{version.outputPrice}</p>
          {version.effectiveAt && <p>生效时间 {formatAdminDate(version.effectiveAt)}</p>}
          {!version.cancelledAt && <VersionActions version={version} busy={busy} submit={submit} />}
        </details>)}
      </div>}
    </section>
    <section className="admin-panel">
      <h2 id="gateway-bindings-heading">业务模型绑定</h2>
      <form method="post" action={endpoint} onSubmit={changeBinding} aria-labelledby="gateway-bindings-heading">
        <fieldset className={styles.fields} disabled={busy || published.length === 0}>
          <legend>添加生效版本</legend>
          <Field label="业务">{(id) => <Select id={id} name="feature" required>
            {BindableAiFeatures.map((feature) => <option key={feature} value={feature}>{AI_FEATURES[feature]}</option>)}
          </Select>}</Field>
          <Field label="模型">{(id) => <Select id={id} name="modelId" required>
            {published.map((model) => <option key={model.modelId} value={model.modelId}>{model.displayName}</option>)}
          </Select>}</Field>
          <ActivationField name="绑定生效时间" />
          <div className={styles.actions}><Button type="submit">保存业务绑定</Button></div>
        </fieldset>
      </form>
      {published.length === 0 && <p>发布模型版本后可添加绑定。</p>}
      <div className={styles.history}>
        {BindableAiFeatures.map((feature) => {
          const bindings = data.bindings.filter((binding) => binding.feature === feature && !binding.cancelledAt)
          const effective = bindings.filter((binding) => !pending(binding.effectiveAt))
          const active = effective.sort((a, b) => Date.parse(b.effectiveAt) - Date.parse(a.effectiveAt))[0]
          const modelName = (binding: AiModelBinding) => latest.find((model) => model.modelId === binding.modelId)?.displayName ?? binding.modelId
          return <div className={styles.record} key={feature}>
            <strong>{AI_FEATURES[feature]}</strong> · {active ? modelName(active) : '旧配置或环境默认值'}
            {bindings.filter((binding) => pending(binding.effectiveAt)).map((binding) => <div key={binding.id} className={styles.actions}>
              <span>{formatAdminDate(binding.effectiveAt)} 切换为 {modelName(binding)}</span>
              <Button variant="quiet" disabled={busy} onClick={() => void submit({
                action: 'cancel_binding', bindingId: binding.id
              }, '已取消计划绑定。')}>取消计划绑定</Button>
            </div>)}
          </div>
        })}
      </div>
    </section>
    <section className="admin-panel">
      <div className="admin-panel-heading">
        <h2>供应商调用与对账</h2>
        <Button variant="secondary" disabled={busy} onClick={() => void mutate()}>刷新账本</Button>
      </div>
      {data.calls.length === 0 ? <p>暂无供应商调用。</p> : <div className={styles.history}>
        {data.calls.map((call) => <CallDetails call={call} key={call.callId} busy={busy} submit={submit} />)}
      </div>}
    </section>
  </div>
}

type Submit = (input: Record<string, unknown>, success: string) => Promise<unknown>

function VersionActions({ version, busy, submit }: { version: AiModelVersion; busy: boolean; submit: Submit }) {
  const title = useId()
  const scheduled = pending(version.effectiveAt)
  const action = version.effectiveAt ? 'rollback' : 'publish'
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const command = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') ?? action
    if (command === 'test-text' || command === 'test-vision') {
      void submit({ action: 'test', versionId: version.versionId, vision: command === 'test-vision', streaming: command === 'test-text' }, '')
      return
    }
    void submit({ action: command, versionId: version.versionId, effectiveAt: activation(values) },
      command === 'cancel_publication' ? '已取消计划发布。' : command === 'rollback' ? '已创建回滚版本。' : '模型版本已发布。')
  }
  return <form aria-labelledby={title} method="post" action={endpoint} onSubmit={handleSubmit}>
    <fieldset disabled={busy} className={styles.fields}>
      <legend id={title}>版本 {version.version} 操作</legend>
      {!scheduled && <ActivationField name="版本生效时间" />}
      <div className={styles.actions}>
        <Button type="submit" value={scheduled ? 'cancel_publication' : action}>
          {scheduled ? '取消计划发布' : action === 'publish' ? '发布版本' : '回滚到此版本'}
        </Button>
        <Button variant="secondary" type="submit" value="test-text">测试文本流式输出</Button>
        <Button variant="secondary" type="submit" value="test-vision">测试图片识别</Button>
      </div>
    </fieldset>
  </form>
}

const reconciliationLabels: Record<string, string> = {
  pending_reconciliation: '待对账', configured_usage: '已按配置计量', vendor_verified: '已核对供应商账单',
  not_dispatched: '未发送', duplicate_provider_call: '供应商重复记录'
}
function CallDetails({ call, busy, submit }: { call: AiReconciliationItem; busy: boolean; submit: Submit }) {
  const title = useId()
  const labels = [
    ['providerRequestId', '供应商请求编号', call.providerRequestId ?? ''],
    ['evidence', '账单或官方用量记录编号', ''],
    ['additionalCny', 'Token 之外的额外费用 (人民币)', ''],
    ['vendorBilledCny', '供应商实际账单金额 (人民币)', '']
  ] as const
  function reconcile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    void submit({
      action: 'reconcile', callId: call.callId,
      ...Object.fromEntries(labels.map(([key]) => [key, values.get(key)])),
      inputTokens: Number(values.get('inputTokens')), outputTokens: Number(values.get('outputTokens')),
      inputPrice: values.get('inputPrice') || undefined, outputPrice: values.get('outputPrice') || undefined
    }, '已保存供应商对账和成本。')
  }
  return <details className={styles.record}>
    <summary>{AI_FEATURES[call.feature]} · {call.model} · {call.overdue ? '对账超时' : reconciliationLabels[call.reconciliation]}</summary>
    <p>业务请求 {call.operationId} · 已结算合计 {call.operationTotalCny ?? '—'} 元 · 尝试 {call.retry + 1} · {formatAdminDate(call.startedAt)}</p>
    <p>调用编号 {call.callId}{call.providerRequestId && <> · 供应商编号 {call.providerRequestId}</>}</p>
    <p>{call.costOwner === 'operations' ? '运营成本' : '会员业务成本'} · 预留 {call.reservedCny ?? '—'} ·
      配置计量 {call.totalCny ?? '—'} · 供应商账单 {call.vendorBilledCny ?? '—'}（人民币）</p>
    {['pending_reconciliation', 'configured_usage'].includes(call.reconciliation) && <form
      method="post" action={endpoint} onSubmit={reconcile} aria-labelledby={title}>
      <fieldset disabled={busy} className={styles.fields}>
        <legend id={title}>填写已核实的供应商用量</legend>
        {labels.map(([key, label, value]) => <Field key={key} label={label}>
          {(id) => <Input id={id} name={key} required defaultValue={value} />}
        </Field>)}
        <Field label="实际输入 Token">{(id) => <Input id={id} name="inputTokens" type="number" required min={0} defaultValue={call.inputTokens ?? ''} />}</Field>
        <Field label="实际输出 Token">{(id) => <Input id={id} name="outputTokens" type="number" required min={0} defaultValue={call.outputTokens ?? ''} />}</Field>
        {!call.priceVersionId && <>
          <Field label="调用时的输入单价 (人民币 / 百万 Token)">
            {(id) => <Input id={id} name="inputPrice" inputMode="decimal" required />}
          </Field>
          <Field label="调用时的输出单价 (人民币 / 百万 Token)">
            {(id) => <Input id={id} name="outputPrice" inputMode="decimal" required />}
          </Field>
        </>}
        <div className={styles.actions}><Button type="submit">保存对账</Button></div>
      </fieldset>
    </form>}
  </details>
}
