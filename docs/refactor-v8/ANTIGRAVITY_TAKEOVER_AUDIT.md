# 空与梦 IELTS Writing AI — Antigravity 全站接管审计报告

- **接管日期**：2026-11-30
- **起点基线**：`8c1a8a5c1605c6f3a14ea93db3627f34bcfbb4bb`（Codex V5-A 候选提交）
- **接管分支**：`antigravity/ielts-v8-v5-takeover`（隔离分支，未触碰生产分支与生产数据库）
- **历史隔离 Preview**：`https://ielts-writing-v8-staging-n6e7xvi55-allensyks-projects.vercel.app`
- **最高保护对象**：
  1. 用户已确认的 Antigravity 官网首页（11 个冻结文件，`docs/refactor-v8/evidence/module10c-v5-homepage-source.json`）—— 本轮改动 `0` 文件，SHA-256 11/11 一致。
  2. Task 1 图表绘制与生成协议（34 个受保护源文件 + 129 条 `.task1-*` 样式规则）—— 本轮改动 `0` 文件，15 样本 30 张桌面/移动 PNG 回归通过。

## 1. 接管前现状核查（真实源码 + 20 张用户问题截图 + ZIP 资料）

经完整核对当前仓库源码、历史实施记录及用户提供的 `/Users/allen/Downloads/IELTS_V5_Antigravity_Protected.zip`（含 `CODEX_EXECUTION_PROMPT.txt`、`SCREENSHOT_INDEX.txt` 与 20 张实测问题截图），发现 Codex V5-A 仅完成了极少数代表性控件，大量核心业务与全站 UI 一致性要求并未实际落地：

| 类别 | 接管前实际缺口 | 本轮接管处置结果 |
| --- | --- | --- |
| Safari 日期空值显示当天 | `WorkspaceControls.tsx` 使用原生 `<input type="date">` + `color: transparent` 样式补丁，Safari 仍显示当天 | 彻底替换为跨浏览器 `type="text"` + 北京时间月历弹层 `DateRangePicker`，WebKit 实测空值严格为空字符串 `""` |
| 全站重复标题 | `AppShell.tsx` 的 `contentHeadingRoutes` 包含 12 个工作区页面，导致顶栏与正文双标题 | 收敛为仅 `/result` 渲染正文文章主标题，其余工作区页严格 1 个 `<h1>` |
| 鼠标点击框线与编辑器棕色内线 | `.editor-textarea.ds-field:focus` 切换背景色，`:focus-visible` 绘制 2px 棕色内阴影；`.auth-form input:focus` 含蓝框；全局缺 pointer/keyboard 模态隔离 | `AppShell` 引入内页全局 `data-app-modality="pointer" \| "keyboard"`（首页不生效）；清零编辑器聚焦变色与棕线；键盘 Tab 与 `forced-colors` 高对比度完整保留 |
| 学习规划多出第 4 指标与冗余跳转 | `/study-plan` 顶部显示第 4 项统计指标、含 `学习分析` 按钮，日历选中态有硬边框，左右列 `stretch` 产生空洞 | 严格收敛为 3 项指标（`当前 Writing`、`Writing 目标` 内联设置按钮、`今日剩余`），移除冗余入口，日历选中态柔和无硬框，双列 `align-items: start` |
| 学习分析缺真实 PDF/TXT 导出 | `/analytics` 堆叠满屏虚线与空白表格，无真实服务端导出接口 | 新增零额外 AI 调用的 `/api/analytics/export`（UTF-8 TXT + 原生多页中文 A4 PDF）与 `/analytics/print`；界面重构为极简趋势总览 |
| 共享题库与永久跨来源去重缺失 | 无规范化题目主表、无跨来源映射表、无 `user_question_completions` 永久排除、无历史回填与管理台 | 交付完整迁移 `20261130060000_shared_question_pool_and_completions.sql`、规范化哈希引擎、出题 0-AI 复用、提交同步落库、安全回填及 `/admin/question-pool` |
| 北京时间不统一 | 多处使用 `new Date().toISOString().slice(0, 10)` UTC 截断或浏览器本地时区 | 全站学习自然日统一至 `Asia/Shanghai`（含今日、月历、考试日、14 天分析、分享卡及 SQL `replay_writing_skill` 跨日判定）；会员 AI 额度保留真实 UTC 滚动时长 |
| 批改等待旧面板 & 无成绩单揭晓动效 | `app/write/[mode]/page.tsx` 仍使用旧静态等待框，且 `submitMock` 缺少中止检查 | 交付专属 `AssessmentReveal`（封印成绩卡 + 弹簧开启揭晓 Overall 与四维分项 + 真实 AbortController 取消 + 立即跳转），直接接入单题与完整模考真实提交链路 |
| 旧页面布局与遗留蓝色样式残留 | `/support`、`/billing`、`/history`、`/practice`、`/login`、`/admin` 仍含卡片嵌套、`#0a66ff` 亮蓝链接、`0.0` 分数污染、深色不可读色值与硬编码版本号 | 逐页同步至官网暖白/暖黑/陶土红体系；`0.0` 拦截为 `—`；`next.config.mjs` 注入真实版本；管理端同步主色并新增共享题库入口 |

## 2. 缺失资料与验证边界声明

- 本轮核对的所有仓库文档、迁移、代码与 `IELTS_V5_Antigravity_Protected.zip` 均存在且已读取，无凭空补造内容。
- **尚未覆盖的生产级验证边界**（已在 [RELEASE-CHECKLIST.md](RELEASE-CHECKLIST.md) 明确保持未勾选）：
  1. 真实 macOS/iOS 原生 Safari App 与物理触屏手机实测（本轮在 Playwright WebKit 引擎与 390px/320px 移动视口完成自动化验证）。
  2. 真实托管 Supabase 数据库重放与生产 DB 迁移对账（本轮未写入生产数据库）。
  3. 真实付费 AI 模型端到端调用与真实支付通道（Stripe/微信/支付宝）交易验证。
  4. 真实匿名历史数据集上的 BKT / 目标优化算法回测与校准。
