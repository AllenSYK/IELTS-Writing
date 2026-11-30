# 设计系统提取与全站同步报告（以 Antigravity 官网首页为唯一基准）

## 1. 从已确认官网首页提取的真实视觉基准

所有内部工作区、认证页、定价页、帮助反馈、会员中心及管理后台均直接向冻结的 `app/styles/public-site.css`（`[data-public-site]`）靠拢，未反向修改首页任何文件或样式变量：

| 设计维度 | 浅色基准（提取自官网首页） | 深色基准（提取自官网首页） | 全站应用方式 |
| --- | --- | --- | --- |
| 主画布（Canvas） | `#faf9f5` | `#181715` | `--ds-canvas` / `.app-content` / `.auth-shell` / `.admin-shell` |
| 侧栏与凹陷表面（Surface Subtle） | `#f5f4ee` | `#1f1e1b` | `--ds-recessed` / `.app-sidebar` / `.admin-sidebar` |
| 卡片表面（Surface） | `#ffffff` | `#24221e` | `--ds-surface` / 统一 1px 柔和边框，取消重阴影 |
| 主文字（Ink） | `#141413` | `#f3f1eb` | `--ds-ink` |
| 次级文字（Muted / Tertiary） | `#52514e` / `#6a6862` | `#b6b2a8` / `#8f8b81` | `--ds-muted` / `--ds-tertiary` |
| 品牌陶土红主色（Accent） | `#c6613f`（Hover `#b45333`） | `#d99272` | `--ds-accent` / `--ds-action` / 主按钮 / 成绩单顶线 / 趋势主曲线 |
| 线条与分隔（Border / Subtle Rule） | `#dedbd1` / `#e7e4dc` | `#35322c` / `#2c2924` | `--ds-border` / `--ds-rule-subtle` |
| 标题衬线字体 | `var(--font-editorial)`（`Newsreader` + 中文衬线回退） | 同左 | 成绩单标题、报告主标题、登录主标题、批改揭晓标题 |
| 正文与数字 | 无衬线体系 + `font-variant-numeric: tabular-nums` | 同左 | 倒计时、字数统计、分数、表格与额度条 |
| 控件圆角与高度 | 卡片 `16–20px`、控件 `10px`、工具栏 `36px`、主表单 `40px`、触屏 `44px` | 同左 | `WorkspaceControls` + `design-components.css` 全局统一 |
| 弹簧物理手感 | 匹配首页 `stiffness ≈ 240, damping ≈ 27` 的 CSS `linear()` 弹簧曲线 | 同左 | `AssessmentReveal` 容器入场与展开、`prefers-reduced-motion` 自动降级 |

## 2. 首页源码指纹与视觉保护结论

- **11 个冻结文件**（`docs/refactor-v8/evidence/module10c-v5-homepage-source.json`）：逐文件 SHA-256 核对 `11/11` 完全一致，本轮提交 Diff 中涉及首页文件数为 `0`。
- **计算样式核对**：`[data-public-site]` 浅色与深色实测 CSS 属性与基线 `100%` 一致。
- **8 张首页视觉截图**（桌面/iPhone 13 × 深浅主题 × 首屏/总评弹窗）：5/8 逐字节 SHA-256 一致；其余 3 张桌面图差异仅 45–75 像素（<0.036%，源于 `next dev` 与 `next start` 亚像素圆角抗锯齿渲染），经并排肉眼核查视觉完全一致。

## 3. 全站同步落地覆盖范围

- **公共框架**：`AppShell`（唯一 `<h1>`、指针/键盘焦点模态隔离、安全滚动监听）、`WorkspaceControls`（Safari 友好 `DateRangePicker` 与统一 36/40/44px 控件）、`design-components.css`。
- **核心学习流**：`/practice`、`/practice/upload`、`/ielts/past-papers`、`/write/[mode]`（含 `AssessmentReveal`）、`/result`、`/history`、`/study-plan`、`/study-plan/errors`、`/study-plan/errors/skills`、`/analytics`、`/analytics/print`。
- **账号与商业化**：`/login`、`/register`、`/forgot-password`、`/pricing`、`/billing`、`/billing/invitations`、`/support`、`/settings`、`/privacy`、`/terms`。
- **管理后台**：`app/admin.css` 全套色调与字号同步 + `/admin/question-pool` 共享题库与去重控制台。
