'use client'

import { useState, type FormEvent } from 'react'
import useSWR from 'swr'
import { Button, Input, Select, Textarea } from '@/components/ui/controls'
import { Dialog } from '@/components/ui/overlays'
import { announcementAudiences, announcementAudienceLabels, type SiteAnnouncement } from '@/lib/site-announcement'
import styles from '@/components/announcements/announcement.module.css'
import adminStyles from './announcements.module.css'

type Audience = typeof announcementAudiences[number]
type Announcement = SiteAnnouncement & {
  audience: Audience
  status: 'draft' | 'published' | 'retired'
  published_at: string | null
  expires_at: string | null
  displayed: number
  dismissed: number
  read_count: number
}
const endpoint = '/api/admin/announcements'
const statusLabels = { draft: '草稿', published: '已发布', retired: '已结束' }
const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })

async function load(url: string): Promise<{ items: Announcement[]; observedAt: string }> {
  const response = await fetch(url, { cache: 'no-store' })
  if (!response.ok) throw new Error('无法加载公告。')
  return response.json()
}

function localDateInput(value: string | null | undefined) {
  if (!value) return ''
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

export function AnnouncementAdmin() {
  const { data, error, mutate } = useSWR(endpoint, load)
  const [selected, setSelected] = useState<Announcement>()
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [audience, setAudience] = useState<Audience>('all')
  const [expires, setExpires] = useState('')
  const [preview, setPreview] = useState(false)
  const [confirmation, setConfirmation] = useState<'publish' | 'retire' | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  const editable = selected?.status !== 'retired'
  const dirty = Boolean(selected && (title !== selected.title || content !== selected.content
    || audience !== selected.audience || expires !== localDateInput(selected.expires_at)))

  function edit(item?: Announcement) {
    setSelected(item)
    setTitle(item?.title ?? '')
    setContent(item?.content ?? '')
    setAudience(item?.audience ?? 'all')
    setExpires(localDateInput(item?.expires_at))
    setMessage('')
  }

  async function save(action: 'create' | 'save' | 'revise' | 'publish' | 'retire') {
    if (busy) return
    setBusy(true)
    setMessage('')
    setFailed(false)
    try {
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action, id: selected?.id, version: selected?.version,
          title, content, audience, expiresAt: expires ? new Date(expires).toISOString() : null
        })
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.message || '保存失败。')
      const item: Announcement = body.item
      edit(item)
      setConfirmation(null)
      setMessage(action === 'publish' ? '公告已发布。' : action === 'retire' ? '公告已结束。' : '公告已保存。')
      void mutate()
    } catch (failure) {
      setFailed(true)
      setMessage(failure instanceof Error ? failure.message : '保存失败。')
    } finally { setBusy(false) }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void save(selected ? 'save' : 'create')
  }

  return <section className={adminStyles.page}>
    <header className={adminStyles.header}>
      <h1>全站公告</h1>
      <Button variant="secondary" onClick={() => edit()} disabled={busy}>新建公告</Button>
    </header>
    {error && <p role="alert">无法加载公告。 <Button variant="quiet" onClick={() => void mutate()}>重试</Button></p>}
    {!data && !error && <p role="status">正在加载公告…</p>}
    {data?.items.length ? <div className={adminStyles.scroll} tabIndex={0} role="region" aria-label="公告列表">
      <table className="admin-table">
        <thead><tr><th scope="col">公告</th><th scope="col">范围</th><th scope="col">状态</th>
          <th scope="col">已展示</th><th scope="col">已确认</th><th scope="col">已关闭</th></tr></thead>
        <tbody>{data.items.map((item) => <tr key={item.id + item.version}>
          <th scope="row"><Button variant="quiet" onClick={() => edit(item)} disabled={busy}>{item.title} · v{item.version}</Button></th>
          <td>{announcementAudienceLabels[item.audience]}</td>
          <td>{item.expires_at && Date.parse(item.expires_at) <= Date.parse(data.observedAt) && item.status === 'published' ? '已到期' : statusLabels[item.status]}</td>
          <td>{item.displayed}</td><td>{item.read_count}</td><td>{item.dismissed}</td>
        </tr>)}</tbody>
      </table>
    </div> : data && <p>暂无公告。</p>}
    <form className={adminStyles.form} onSubmit={submit}>
      <h2>{selected ? `公告 v${selected.version}` : '新建公告'}</h2>
      {selected?.published_at && <p>发布时间 <time dateTime={selected.published_at}>{dateFormat.format(new Date(selected.published_at))}</time></p>}
      <label>标题<Input required maxLength={100} value={title} onChange={(event) => setTitle(event.target.value)} disabled={!editable || busy} /></label>
      <label>正文<Textarea required rows={7} maxLength={6000} value={content} onChange={(event) => setContent(event.target.value)} disabled={!editable || busy} /></label>
      <label>展示范围<Select value={audience} onChange={(event) => setAudience(event.target.value as Audience)} disabled={!editable || busy}>
        {announcementAudiences.map((value) => <option key={value} value={value}>{announcementAudienceLabels[value]}</option>)}
      </Select></label>
      <label>到期时间（本地时间，可选）<Input type="datetime-local" value={expires} onChange={(event) => setExpires(event.target.value)} disabled={!editable || busy} /></label>
      <div className={adminStyles.actions}>
        <Button type="button" variant="secondary" onClick={() => setPreview(true)} disabled={!title.trim() || !content.trim()}>预览</Button>
        {editable && <Button type="submit" variant="primary" disabled={busy || (selected?.status === 'published' && audience !== selected.audience)}>
          {selected?.status === 'published' ? '保存小幅修订' : '保存草稿'}</Button>}
        {selected?.status === 'published' && <>
          <Button type="button" variant="secondary" disabled={busy || !title.trim() || !content.trim()} onClick={() => void save('revise')}>创建新版草稿</Button>
          <Button type="button" variant="quiet" disabled={busy} onClick={() => setConfirmation('retire')}>结束公告</Button>
        </>}
        {selected?.status === 'draft' && <Button type="button" variant="secondary" disabled={busy || dirty}
          onClick={() => setConfirmation('publish')}>发布公告</Button>}
      </div>
      {message && !confirmation && <p role={failed ? 'alert' : 'status'}>{message}</p>}
    </form>
    <Dialog open={preview} title={title || '公告预览'} onClose={() => setPreview(false)}>
      <p className={styles.content}>{content}</p>
    </Dialog>
    <Dialog open={Boolean(confirmation)} title={confirmation === 'publish' ? '发布公告' : '结束公告'}
      onClose={() => { setConfirmation(null); setMessage('') }} closeDisabled={busy}
      footer={<Button variant="primary" disabled={busy} onClick={() => confirmation && void save(confirmation)}>确认</Button>}>
      <p>{confirmation === 'publish' ? '符合范围的用户下次登录后会看到此公告。' : '尚未看到公告的用户将不再收到此版本。'}</p>
      {message && failed && <p role="alert">{message}</p>}
    </Dialog>
  </section>
}
