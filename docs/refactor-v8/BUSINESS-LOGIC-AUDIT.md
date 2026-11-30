# 全站核心业务逻辑审计报告

本报告核查本次接管中所有新增或修复的核心业务链路，确保页面、API、数据层与单元测试真实闭环（绝不以“仅存在文件或表结构”作为交付依据）。

## 1. 业务闭环核验清单

| 业务域 | 真实入口与页面调用 | 后端 / 数据层实现 | 边界与异常处理 | 验证状态 |
| --- | --- | --- | --- | --- |
| AI 出题与共享题库 0-AI 复用 | `/practice` -> `/write/[mode]` -> `POST /api/ai/generate-prompt` | `lib/shared-question-pool/pool.ts` 先查规范化池（排除 `user_question_completions` + 单飞并发锁），命中则 0 次 AI 调用直接返回；未命中调 AI 后立刻经 `validator.ts` 校验入库（`register_canonical_question`）再返回 | 完整模考同时抽取未做过的 Task 1 + Task 2；缺图/坏结构题目直接拦截拒入池；不改动锁定的 `lib/writing-question-generation.ts` | 单测 7/7 通过 + 源码调用链核实 |
| 跨来源永久完成去重 | 提交批改 `POST /api/user/writing-records`；学习规划 `lib/adaptive-learning/server.ts`、`lib/question-selection.ts`、`lib/study-plan/materialize.ts` | `record_user_question_completion` 同步写入 `user_question_completions` 与 `user_question_completion_events`；完整模考分别记录 Task 1 与 Task 2 两道题；AI 出题、随机抽题与自适应排程统一读取并永久排除已完成题 | 仅有效完成记录触发永久排除（草稿、中途取消、未完成失败记录不计入完成） | 单测通过 + 同步调用链核实 |
| 历史作文完成记录安全回填 | `/admin/question-pool`「安全回填历史完成记录」-> `POST /api/admin/question-pool` | `backfillUserCompletionsFromWritingRecords` 仅新增映射与完成记录，绝不修改/删除 `writing_records`；无法安全匹配的旧记录写入 `question_completion_backfill_unmatched` 供人工审计，不静默丢弃也不伪造 | 幂等可重跑；触发器 `trg_writing_records_auto_completion` 作为写库兜底 | 单测通过 + SQL/API 核实 |
| 批改状态机与成绩单揭晓 | `app/write/[mode]/page.tsx` 单题提交与模考提交 | `lib/assessment-reveal-state.ts` 严格区分 `idle / submitting / processing / cancelling / revealing / ready / failed / canceled`；同步修复 `submitMock` 缺少 `flushDraftSave()` 后中止检查的遗留缺陷 | 取消时立即 `AbortController.abort()`；失败态明确区分单题失败与模考部分失败，并完整保留作文草稿 | 单测 3/3 + 真实浏览器取消/揭晓全链通过 |
| 北京时间统一与额度滚动窗分离 | `lib/date-utils.ts`、`app/api/study-plan/*`、`lib/adaptive-learning/server.ts`、`lib/share-cards.ts`、`lib/writing-records.ts`、`supabase/migrations/20261130060000_*.sql` | 学习自然日统一 `Asia/Shanghai`；会员 AI 额度（5h / 24h / 7d）保持真实 UTC 经过时长，仅将恢复时间戳格式化为北京时间展示 | 跨 UTC 午夜（如北京时间 00:30 = UTC 前一日 16:30）单测验证不会出现“提前/滞后一天”错位 | 单测 3/3 通过 |
| 学习分析真实 PDF / TXT 导出 | `/analytics`「导出报告」菜单（PDF / TXT / 打印预览）-> `GET /api/analytics/export` & `/analytics/print` | `lib/analytics-report/builder.ts` 汇总 15 节完整数据，**0 次额外 AI 调用**；`render-pdf.ts` 双字体引擎生成标准多页 A4 PDF；`render-txt.ts` 生成结构化 UTF-8 文本 | 登录鉴权 + `401` 防护；空历史用户仍生成合规中文摘要与建议，不报错崩溃 | 单测 2/2 + 浏览器实测下载 + Quick Look PDF 渲染目检通过 |
| 历史与报告 `0.0` 分数防护 | `app/history/page.tsx`、`components/evaluation/ScoreSummary.tsx`、`lib/writing-records.ts` | 对 `<= 0`、NaN、空白或失败态分数统一展示 `—`，不再输出误导性 `0.0` | 覆盖总分与 TA/TR/CC/LR/GRA 全部维度 | 浏览器实测与单测通过 |
| 会员中心与未上架目录容错 | `components/billing/MembershipCenter.tsx`、`MembershipPurchase.tsx` | 无旧自动续费订阅、无发票且无 Portal 入口时自动隐藏空旧订阅块；目录未发布（`offers.length === 0`）时清晰提示而非展示坏按钮 | 保留既有 `SidebarQuota` 与全部既有支付 API 不动 | 亮/暗桌面与移动实测通过 |
