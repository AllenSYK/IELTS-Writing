import { z } from 'zod'
import { SkillWorkspace } from './SkillWorkspace'
import { SkillsById } from '@/lib/skill-mastery/catalog'

export const metadata = { title: '写作专项与错题复习' }

export default async function SkillPage({ searchParams }: {
  searchParams: Promise<{ record?: string; attempt?: string; skill?: string; task?: string }>
}) {
  const query = await searchParams
  const id = z.string().uuid()
  return <SkillWorkspace record={id.safeParse(query.record).data} attempt={id.safeParse(query.attempt).data}
    skill={SkillsById.get(query.skill ?? '')?.id} task={z.enum(['task1','task2']).safeParse(query.task).data} />
}
