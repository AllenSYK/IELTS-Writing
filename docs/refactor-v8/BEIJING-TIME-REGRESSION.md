# 全站统一北京时间（`Asia/Shanghai`）回归验证报告

## 1. 时区边界规范

- **学习自然日体系（统一 `Asia/Shanghai` / UTC+8）**：
  - 今日日期、当前月份、星期判定、动态月历高亮「今天」、考试日期倒计时、滚动 14 天排程、学习分析近 14/30 天窗口、历史记录与错题日期格式化、分享成绩卡日期、PDF/TXT 分析报告生成时间戳、数据库 `private.replay_writing_skill` 跨自然日掌握判定。
- **会员 AI 额度与绝对时间窗口（严格保持真实 UTC 经过时长）**：
  - 5 小时、24 小时、7 天及会员周期滚动额度按真实 `TIMESTAMPTZ` 经过时长计算，绝不因时区截断而错算额度；仅在界面向用户展示「恢复时间」「到期时间」时格式化为 `Asia/Shanghai` 并显式标明「北京时间」。

## 2. 源码改造清单

| 模块 / 文件 | 改动内容 |
| --- | --- |
| `lib/date-utils.ts` | 定义权威常量 `LEARNING_TIME_ZONE = 'Asia/Shanghai'`，提供 `getBeijingDateKey`、`getBeijingMonthKey`、`getBeijingWeekday`、`formatBeijingDate`、`formatBeijingDateTime` 及向后兼容封装 |
| `app/api/study-plan/adaptive/route.ts` | 清除浏览器/UTC 日期漂移，默认参数与月份边界统一按 `Asia/Shanghai` 计算 |
| `lib/adaptive-learning/server.ts` | 滚动 14 天排程、14 天分析窗口、任务完成自然日统一使用 `getBeijingDateKey` |
| `app/api/study-plan/generate/route.ts` | 计划起止日与考试日期比对统一按北京时间自然日 |
| `lib/share-cards.ts` | 成绩与趋势分享图日期水印统一 `formatBeijingDate` |
| `lib/writing-records.ts` & `app/study-plan/errors/notebook-format.ts` | 历史与错题本列表日期展示统一 `Asia/Shanghai` |
| `components/ui/WorkspaceControls.tsx` | `DateRangePicker` 内置月历「今日」高亮按 `getBeijingDateKey` 计算，与服务器完全一致 |
| `components/billing/MembershipCenter.tsx` | 额度恢复时间与会员到期时间显式按北京时间格式化并保留「按真实滚动时长恢复」说明 |
| `supabase/migrations/20261130060000_shared_question_pool_and_completions.sql` | 更新 `private.replay_writing_skill` 跨日判定从 `AT TIME ZONE 'UTC'` 升级为 `AT TIME ZONE 'Asia/Shanghai'` |

## 3. 自动化回归证据

- **单元测试**：`tests/beijing-time.test.ts`（3/3 通过），核心覆盖跨 UTC 午夜边界场景：
  - `2026-11-29T16:30:00Z`（UTC 仍在 11 月 29 日，北京时间已进入 `2026-11-30 00:30`）-> 严格返回 `2026-11-30`、月份 `2026-11`、星期一；
  - `2026-11-29T15:59:59Z`（北京时间 `2026-11-29 23:59:59`）-> 严格返回 `2026-11-29`；
  - 月末跨月与农历/闰年 2 月 29 日日期步进均无时区偏移。
- **浏览器实测**：`/study-plan`、`/analytics`、`/billing`、`/history` 与导出的 PDF/TXT 报告均正确展示北京时间日期与标注。
