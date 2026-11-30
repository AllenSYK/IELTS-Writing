# 端到端用户旅程测试报告（Antigravity 接管版）

测试在生产模式构建（`next build --webpack` + `next start`，共 137 条路由）与本地回环 Supabase 夹具环境下执行，覆盖 **Playwright Chromium**（1440×900 亮/暗、1280×800 录屏、390×844 与 320×844 手机视口）及 **Playwright WebKit（Safari 引擎）**。

## 1. 全量验证旅程清单

| 旅程编号 | 覆盖页面与操作链 | 浏览器引擎 | 核心断言与结果 |
| --- | --- | --- | --- |
| J1 | 官网首页 `/`（亮/暗、桌面/iPhone 13、Tab 演示、总评与批注弹窗、深浅切换持久化） | Chromium + WebKit | **通过** — SEO/JSON-LD、计算样式与 11 个冻结源码 SHA-256 100% 一致；无 API 写操作 |
| J2 | 雅思真题 `/ielts/past-papers` 展开高级筛选、空日期检查、月历选日、清除筛选、Task 联动与 36px 对齐 | WebKit + Chromium | **通过** — 空日期严格为 `""`（无当天默认值）；5 个顶行控件实测全部 `36px`，高度差 `0px`、中心差 `0px` |
| J3 | 写作练习 `/practice` 单标题、配置切换、草稿弹窗、上传题目 `/practice/upload` | Chromium (Light + Dark) | **通过** — 严格 1 个 `<h1>`，Esc 恢复焦点，深浅主题渲染干净无溢出 |
| J4 | 正式写作 `/write/task1` 聚焦编辑区 -> 提交作文 -> `AssessmentReveal` 取消等待 | Chromium | **通过** — 编辑器点击无变色无棕线；点击 `取消等待` 触发真实 `AbortController`，进入已取消态，点击 `返回写作编辑区` 后 175 词原文 100% 完整保留 |
| J5 | 正式写作 `/write/task1` 提交作文 -> `AssessmentReveal` 封印等待 -> 真实落库后展开 Band 7.0 + 四维 -> 点击 `立即查看完整报告` -> `/result?id=...` | Chromium（含 `.webm` 录屏） | **通过** — 完整经历 `processing` -> `revealing` -> 跳转 `/result?id=` 全流程，捕获处理态、揭晓态截图与完整交互录屏 |
| J6 | 批改报告 `/result` 四维横排、总评弹窗 `×` 鼠标无框、Tab 切换键盘模态 | Chromium | **通过** — 1440px 四维 4 列排在 1 行；鼠标点按关闭按钮 `outlineStyle === 'none'`；按 `Tab` 后 `data-app-modality === 'keyboard'` |
| J7 | 历史记录 `/history` 6 控件 36px 对齐 + `0.0` 分数拦截 | Chromium | **通过** — 6 控件全部 `36px`（偏差 `0px`）；失败或 `0.0` 记录严格渲染为 `—` |
| J8 | 学习规划 `/study-plan` 3 指标检查 + 跨月选日 + 移动 390px 布局 | Chromium (Light + Dark + Mobile) | **通过** — 严格 3 项指标，无冗余 `学习分析` 入口，日历选中态无边框，390/320px 零横向溢出 |
| J9 | 学习分析 `/analytics` 极简总览 + 真实下载 PDF / TXT 报告 | Chromium (Light + Dark) | **通过** — 下载 `ielts-learning-analytics-14.pdf`（20,683 bytes，含 `%PDF-1.4`、`/STSong-Light`、`%%EOF`）与 `ielts-learning-analytics-14.txt`（4,353 bytes，含北京时间标注、零原始 JSON） |
| J10 | 错题本 `/study-plan/errors` & 专项训练 `/study-plan/errors/skills` | Chromium | **通过** — 单标题，保留错题分类与交互，专注做题隐藏底层列表 |
| J11 | 帮助反馈 `/support`、会员中心 `/billing`、认证 `/login`、定价 `/pricing` | Chromium (Light + Dark + Mobile) | **通过** — 暖白/暖黑同步，零亮蓝残留，390/320px 零横向溢出 |
| J12 | 管理后台 `/admin/question-pool` 共享题库与去重看板 | Chromium (Admin) | **通过** — 正确渲染可用池、30 天命中率、复用/生成比、永久去重记录数、追溯搜索与安全回填入口 |

## 2. 运行摘要与诚实边界

- **控制台/未捕获页面错误**：`pageErrors: 0`。
- **390px 与 320px 横向溢出检查**：覆盖 `/practice`、`/study-plan`、`/analytics`、`/history`、`/support`、`/billing`，全部满足 `scrollWidth - innerWidth <= 2px`。
- **尚未包含的实境测试**：真实物理 iPhone / iPad 触屏、macOS 原生 Safari App、真实付费 AI 模型网关与真实 Stripe/微信/支付宝支付回调（需托管环境人工验真）。
