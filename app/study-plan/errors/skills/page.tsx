import { z } from 'zod'
import { SkillWorkspace } from './SkillWorkspace'

export const metadata = { title: '写作专项与错题复习' }

export default async function SkillPage({ searchParams }: {
  searchParams: Promise<{ record?: string; attempt?: string }>
}) {
  const query = await searchParams
  const id = z.string().uuid()
  return <SkillWorkspace record={id.safeParse(query.record).data} attempt={id.safeParse(query.attempt).data} />
}
