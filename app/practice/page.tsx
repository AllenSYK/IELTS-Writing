import { WorkspaceFrame } from '@/components/ui/WorkspaceControls'
import { Panel } from '@/components/ui/controls'
import { WritingModeSelector } from '@/components/practice/WritingModeSelector'
import { Icon } from '@/components/app-ui'

type PracticeFocus = 'grammar' | 'lexical' | 'cohesion' | 'task'

const focusLabels: Record<PracticeFocus, { title: string; description: string; icon: string }> = {
  grammar: { title: '语法准确性', description: '优先关注主谓一致、句式和标点准确性。', icon: 'spellcheck' },
  lexical: { title: '词汇资源', description: '优先关注词汇替换、搭配和表达精确度。', icon: 'menu_book' },
  cohesion: { title: '结构与衔接', description: '优先关注段落推进、连接词和逻辑清晰度。', icon: 'schema' },
  task: { title: '任务回应', description: '优先关注审题、观点展开和任务完成度。', icon: 'assignment_turned_in' }
}

const modes = [
  {
    mode: 'task1',
    minutes: '20 分钟',
    title: 'Task 1',
    words: '至少 150 词',
    focuses: ['task', 'lexical', 'cohesion'] as PracticeFocus[]
  },
  {
    mode: 'task2',
    minutes: '40 分钟',
    title: 'Task 2',
    words: '至少 250 词',
    focuses: ['grammar', 'lexical', 'cohesion', 'task'] as PracticeFocus[]
  },
  {
    mode: 'mock',
    minutes: '60 分钟',
    title: '完整模考',
    words: '至少 400 词',
    focuses: ['grammar', 'lexical', 'cohesion', 'task'] as PracticeFocus[]
  }
] as const

export default async function PracticePage({
  searchParams
}: {
  searchParams?: Promise<{ focus?: string; drafts?: string; draftTab?: string }>
}) {
  const params = searchParams ? await searchParams : {}
  const focus = params.focus && params.focus in focusLabels ? (params.focus as PracticeFocus) : null

  return (
    <WorkspaceFrame className="ds-stack">
        {focus ? (
          <Panel className="practice-focus-banner ds-inset">
            <span className="mode-icon">
              <Icon name={focusLabels[focus].icon} size={24} />
            </span>
            <div>
              <span className="ui-label">推荐练习重点</span>
              <h2 className="ui-title-md">{focusLabels[focus].title}</h2>
              <p className="ui-body-md">{focusLabels[focus].description}</p>
            </div>
          </Panel>
        ) : null}

        <WritingModeSelector
          initialDraftsOpen={params.drafts === '1'}
          initialDraftTab={params.draftTab === 'task1' || params.draftTab === 'task2' || params.draftTab === 'mock' ? params.draftTab : undefined}
          modes={modes.map((mode) => ({ ...mode, recommended: Boolean(focus && mode.focuses.includes(focus)) }))}
        />
    </WorkspaceFrame>
  )
}
