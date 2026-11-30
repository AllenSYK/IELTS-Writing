'use client'

import { useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import {
  Button, Calendar, Checkbox, EmptyState, ErrorState, IconButton, Input, ListRow, Progress,
  SegmentedControl, Select, Skeleton, Switch, Textarea, UsageIndicator
} from '@/components/ui/controls'
import { PageHeading } from '@/components/ui/layout'
import { FormFields, WorkspaceFrame } from '@/components/ui/WorkspaceControls'
import { Dialog, Drawer, DropdownMenu, Popover, Tooltip } from '@/components/ui/overlays'

const options = [{ value: 'practice', label: '练习' }, { value: 'exam', label: '模考' }, { value: 'custom', label: '自定义', disabled: true }]

export function ComponentPreview() {
  const [view, setView] = useState('practice')
  const [dialog, setDialog] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const [action, setAction] = useState('')
  const [date, setDate] = useState('2026-11-28')
  const [month, setMonth] = useState(10)
  const drawerTrigger = useRef<HTMLButtonElement>(null)
  const dialogTrigger = useRef<HTMLButtonElement>(null)
  const chosenMonth = new Date(2026, month, 1)

  return (
    <WorkspaceFrame className="ds-preview">
      <PageHeading title="空与梦设计系统" description="写作、学习和运营工作区的共享控件与状态。" />
      <div className="ds-columns">
      <section className="ds-panel ds-inset" aria-label="按钮与选项">
        <h2 className="ds-section-title">按钮与选项</h2>
        <div className="ds-actions">
          <Button onClick={() => setAction('已选择主要操作')}>主要操作</Button>
          <Button variant="secondary" disabled>不可用</Button>
          <Button busy>正在保存</Button>
          <Tooltip text="新建练习草稿">{(id) => <IconButton label="新建" aria-describedby={id}><Plus size={18} aria-hidden="true" /></IconButton>}</Tooltip>
        </div>
        <SegmentedControl label="练习模式" options={options} value={view} onChange={setView} />
        <output aria-live="polite">{action}</output>
      </section>
      <section className="ds-panel ds-inset" aria-label="表单">
        <h2 className="ds-section-title">表单</h2>
        <FormFields>
          <label>练习名称<Input placeholder="输入名称" /></label>
          <label>说明<Textarea /></label>
          <label>任务<Select defaultValue="1"><option value="1">Task 1</option><option value="2">Task 2</option></Select></label>
          <label>必填示例<Input required aria-invalid="true" aria-describedby="preview-required-error" /></label>
          <small id="preview-required-error">请输入名称。</small>
          <Checkbox>保存到草稿</Checkbox>
          <Switch>启用通知</Switch>
        </FormFields>
      </section>
      <section className="ds-panel ds-inset" aria-label="弹层">
        <h2 className="ds-section-title">弹层</h2>
        <div className="ds-actions">
          <DropdownMenu label="操作" items={[
            { id: 'rename', label: '重命名', onSelect: () => setAction('已选择重命名') },
            { id: 'archive', label: '归档', onSelect: () => setAction('已选择归档') }
          ]} />
          <Popover label="更多信息"><span>草稿设置</span></Popover>
          <Button ref={dialogTrigger} variant="secondary" onClick={() => setDialog(true)}>打开弹窗</Button>
          <Button ref={drawerTrigger} variant="secondary" onClick={() => setDrawer(true)}>打开抽屉</Button>
        </div>
        <Dialog title="练习设置" open={dialog} triggerRef={dialogTrigger} onClose={() => setDialog(false)}
          footer={<Button onClick={() => setDialog(false)}>完成</Button>}>
          <label>草稿名称<Input defaultValue="Task 1" /></label>
        </Dialog>
        <Drawer title="练习抽屉" open={drawer} triggerRef={drawerTrigger} onClose={() => setDrawer(false)}>
          <Button variant="secondary" onClick={() => setDrawer(false)}>返回</Button>
        </Drawer>
      </section>
      <section className="ds-panel ds-inset" aria-label="状态与日历">
        <h2 className="ds-section-title">状态与日历</h2>
        <Progress label="样例进度" value={3} max={5} />
        <UsageIndicator values={[12, 50, 67]} />
        <Skeleton />
        <ul><ListRow>写作练习</ListRow><ListRow>学习规划</ListRow></ul>
        <EmptyState title="暂无记录" />
        <ErrorState title="读取失败" onRetry={() => setAction('已点击重试')}>演示状态</ErrorState>
        <Calendar label={`${chosenMonth.getFullYear()}年${chosenMonth.getMonth() + 1}月`}
          onPrevious={() => setMonth(month - 1)} onNext={() => setMonth(month + 1)} value={date} onChange={setDate}>
          <p>已选日期 <time>{date}</time></p>
        </Calendar>
      </section>
      </div>
    </WorkspaceFrame>
  )
}
