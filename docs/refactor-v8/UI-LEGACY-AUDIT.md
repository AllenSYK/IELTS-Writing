# 10C V2 · 旧 UI 来源审计

以隔离 V8 Preview 的 a4e7f0157a39303933bf3155e38ba9694f6283ab 为基线。递归检查 app、components 的 JSX、CSS、CSS Modules、内联样式、公共组件、主题、状态和后台。Playwright 记录实际匹配的规则和生成样式表，在浏览器中复查级联。

| 来源 | 实际影响 | 处置 |
| --- | --- | --- |
| globals.css 的焦点、旧按钮和编辑器焦点 | 官网只读文本蓝色描边，关闭按钮双描边，保存按钮蓝灰阴影 | 修改旧规则来源。输入、键盘按钮、Tab 和程序化导航采用对应反馈。 |
| globals.css 及 web-audit-refactor.css 的旧弹窗和报告 | Grid 空行、过大的评分块、批注锚定后仍显示全屏遮罩 | 自适应 Dialog、横向评分行、桌面 Popover 和手机详情。 |
| app-ui、ui-glass 与 Material 字形规则 | 真题、练习、报告、历史、错题、后台和法律页均有直接引用 | 迁至共享 Panel 和 SVG Icon，删除玻璃类和 Material 字体加载。 |
| pricing.css、PricingMotion、旧会员 CSS | 蓝紫背景、亮色光晕、独立旧试用及营销卡 | 三档购买、后台价格、可用付款方式和历史账单共享订单布局。删除无调用方的旧购买、试用视图；历史权益与 API 继续存在。 |
| SidebarQuota | 额外导航项和圆环 | 同行三条线，读本人真实额度接口。 |
| admin.css、认证、错误和等待状态 | 背景渐变、彩色图标底、手写移动导航与加载卡 | 源样式改用主题，复用 Drawer、Button、Input、Select、Badge、Skeleton。 |

Task 1 绘制、原始作图生成及协议不在变更集合内。保留图表依赖的旧主题变量值、图表边界及底色。打印、历史报告布局和原草稿的兼容选择器继续适用。仍保留若干局部布局、状态及语义颜色，逐页证据以实际渲染为准。


## 2026-11-30 · Antigravity 接管全站遗留 UI 清理补充

| 遗留来源 | 实际残留问题 | 接管清理结果 |
| --- | --- | --- |
| `app/globals.css` `.auth-*` 认证区 | 残留 `#0a66ff` / `#174ea6` / `#315fce` 亮蓝链接按钮、硬编码 `#111827` / `#334155` 导致深色模式文字与输入框失真、点击出现蓝框 | 全部替换为 `--ds-ink` / `--ds-muted` / `--ds-action` 语义变量，清除鼠标点击焦点框，亮暗模式实测通过 |
| `app/globals.css` `.editor-textarea.ds-field:focus` | 编辑器聚焦后背景突然切换为浅灰，`:focus-visible` 绘制 2px 棕色内侧阴影线 | 固定透明背景与 `box-shadow: none`，正文排版调整为 17px / 1.72 舒适行距 |
| `app/write/[mode]/page.tsx` 顶栏与等待面板 | 顶栏任务名使用旧 `.ds-badge` 胶囊、正文顶部残留 `.prompt-generation-notice` 降级提醒横幅、批改等待使用旧静态面板 | 顶栏改为素雅 `.exam-task-label`，移除降级提醒条，批改等待全面替换为 `AssessmentReveal` |
| `app/history/page.tsx` 与 `history.module.css` | 混用全局旧 `.history-list` / `.history-card` 产生高度与边距冲突；失败记录渲染 `0.0` | 改为模块专属语义类并统一 36px 筛选栏；`<= 0` 分数统一降级为 `—` |
| `app/support/page.tsx` 与 `components/billing/*` | 帮助页卡片套卡片、版本号硬编码；会员中心对无旧订阅用户仍展示空历史订阅区块 | 帮助页重构为连续 `<details>` FAQ + 40px 清晰边框表单 + `next.config.mjs` 真实版本；会员中心按需隐藏空旧订阅区块并兼容未上架目录 |
| `app/admin.css` | 残留紫色主色 `#6750a4` 与 `9px` 过小分组标题 | 切换至 `var(--ds-action)` 陶土红主色、暖白侧栏与 `11px` 清晰分组标签 |
