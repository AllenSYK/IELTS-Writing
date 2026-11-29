'use client'

import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { useAuth } from '@/components/auth/UserSessionProvider'
import { useToast } from '@/components/interaction-system'
import { Button } from '@/components/ui/controls'
import { DropdownMenu, Dialog } from '@/components/ui/overlays'
import { BRAND_NAME, SITE_ORIGIN } from '@/lib/brand'
import type { ShareCard } from '@/lib/share-cards'
import styles from './share.module.css'

const subscribe = () => () => {}
const shareSupported = () => typeof navigator.share === 'function'
const shareUnsupported = () => false

function imageData(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

type Registered = { userId: string; pathname: string; cards: ShareCard[] }
const ShareCardsContext = createContext<{
  registered: Registered | null
  publish: React.Dispatch<React.SetStateAction<Registered | null>>
} | null>(null)

export function ShareCardsProvider({ children }: { children: ReactNode }) {
  const [registered, publish] = useState<Registered | null>(null)
  return <ShareCardsContext value={{ registered, publish }}>{children}</ShareCardsContext>
}

export function useShareCards(cards: ShareCard[]) {
  const publish = useContext(ShareCardsContext)?.publish
  const pathname = usePathname()
  const { userId } = useAuth()
  useEffect(() => {
    if (!publish || !userId || !cards.length) return
    const entry = { pathname, userId, cards }
    publish(entry)
    return () => publish((current) => current === entry ? null : current)
  }, [cards, pathname, publish, userId])
}

export function ShareActions() {
  const { pushToast } = useToast()
  const pathname = usePathname()
  const { userId } = useAuth()
  const entry = useContext(ShareCardsContext)?.registered
  const cards = entry?.pathname === pathname && entry.userId === userId ? entry.cards : []
  const [exported, setExported] = useState<{ file: File; url: string; image: string; card: ShareCard; owner: typeof entry }>()
  const [isPreparing, setIsPreparing] = useState(false)
  const current = exported && exported.owner === entry && entry?.pathname === pathname && entry.userId === userId ? exported : null

  useEffect(() => () => {
    if (exported) URL.revokeObjectURL(exported.url)
  }, [exported])

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(SITE_ORIGIN)
      pushToast({ kind: 'success', title: '官网链接已复制' })
    } catch {
      pushToast({ kind: 'error', title: '链接复制失败', message: SITE_ORIGIN })
    }
  }

  async function prepare(card: ShareCard) {
    if (isPreparing) return
    setIsPreparing(true)
    try {
      const { renderShareCard } = await import('./render-share-card')
      const blob = await renderShareCard(card)
      const file = new File([blob], `ielts-writing-${card.kind}.png`, { type: 'image/png' })
      const image = await imageData(file)
      setExported({ file, url: URL.createObjectURL(file), image, card, owner: entry })
    } catch {
      pushToast({ kind: 'error', title: '分享卡生成失败', message: '请稍后重试。' })
    } finally { setIsPreparing(false) }
  }

  async function share(file?: File) {
    try {
      if (file) await navigator.share({ title: BRAND_NAME, files: [file] })
      else await navigator.share({ title: BRAND_NAME, url: SITE_ORIGIN })
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        pushToast({ kind: 'error', title: '系统分享暂时不可用' })
      }
    }
  }

  const systemShare = useSyncExternalStore(subscribe, shareSupported, shareUnsupported)
  return <>
    <DropdownMenu label="分享" items={[
      { id: 'copy', label: '复制官网链接', onSelect: () => void copyLink() },
      ...(systemShare ? [{ id: 'system', label: '分享官网', onSelect: () => void share() }] : []),
      ...cards.map((card) => ({
        id: card.kind + card.task,
        label: card.kind === 'score' ? '生成成绩卡' : `分享 ${card.task} 趋势`,
        disabled: isPreparing,
        onSelect: () => void prepare(card)
      }))
    ]} />
    <Dialog open={Boolean(current)} title={current?.card.kind === 'trend' ? '写作趋势分享卡' : '写作成绩分享卡'}
      onClose={() => setExported(undefined)} footer={current && <>
        <a className="ds-button ds-button--primary" href={current.url} download={current.file.name}>下载 PNG</a>
        {systemShare && navigator.canShare?.({ files: [current.file] }) &&
          <Button variant="secondary" onClick={() => void share(current.file)}>系统分享</Button>}
      </>}>
      {current && <div className={styles.preview} role="img" aria-label={current.card.kind === 'score'
        ? `${current.card.task} Overall ${current.card.band} 成绩分享卡` : `${current.card.task} 写作趋势分享卡`}
        style={{ backgroundImage: `url("${current.image}")` }} />}
    </Dialog>
  </>
}
