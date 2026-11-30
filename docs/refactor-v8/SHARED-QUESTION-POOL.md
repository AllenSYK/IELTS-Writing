# 共享题库与永久跨来源完成去重架构设计

## 1. 设计目标

1. **所有 AI 生成的合规题目立即归档入全局共享规范池**，全平台学员共享复用，显著降低重复出题的 AI 成本与等待时延。
2. **同一题目无论来自 AI 生成、雅思真题库、历史内置题库、学习规划派发还是完整模考中的某一半**，通过确定性规范化指纹映射至同一 `canonical_question_id`。
3. **同一学员一旦真正完成某道题（提交并落库有效批改记录）**，该题在该学员的所有随机抽题、AI 出题、真题随机推荐与学习规划排程中**永久排除**（仍允许学员主动进入历史记录重写或手动从真题列表点开练习）。
4. **严格保护 Task 1 原始生成逻辑与图表协议**：所有共享池拦截、校验、归档与抽取均在 `lib/shared-question-pool/` 与 `app/api/ai/generate-prompt/route.ts` 边界层完成，不修改锁定的 `lib/writing-question-generation.ts` 与 34 个 Task 1 受保护文件。

## 2. 数据库表结构与 RPC（`supabase/migrations/20261130060000_shared_question_pool_and_completions.sql`）

全部 7 张表启用严格 `RLS`（仅 `service_role` 可读写，防止客户端绕过或篡改全局题库与完成态）：

| 对象 | 类型 | 职责 |
| --- | --- | --- |
| `canonical_questions` | Table | 全局规范化题目主表，含 `canonical_question_id`（`Q-T1-<sha256>` / `Q-T2-<sha256>`）、可读短码 `short_code`（`T1-XXXXXXXX`）、`fingerprint_version`（`v1`）、规范化载荷、结构状态（`active` / `rejected` / `archived`）、是否可共享复用 `shareable` |
| `question_identity_aliases` | Table | 跨来源映射表（`source_type` + `source_key` -> `canonical_question_id`），支持 `past_paper`、`bank`、`ai_generated`、`uploaded`、`legacy_record` 等多来源归一 |
| `user_question_completions` | Table | 学员永久完成去重主表（`(user_id, canonical_question_id)` 复合主键），记录 `first_completed_at`、`last_completed_at`、`completion_count`、`latest_writing_record_id` |
| `user_question_completion_events` | Table | 每次完成的审计事件流水（含 `writing_record_id`、`source_type`、`task_slot`、`completed_at`） |
| `shared_question_pool_events` | Table | 共享池运营指标流水（`pool_hit`、`ai_generated`、`invalid_rejected`、`duplicate_rejected`、`pool_exhausted`） |
| `question_duplicate_candidates` | Table | 近重复待审候选对（Token Jaccard 相似度 ≥ 0.82 时自动入队供后台人工审阅合并，不自动误杀） |
| `question_completion_backfill_unmatched` | Table | 历史作文回填时无法安全匹配的异常记录队列，供管理员核查 |
| `register_canonical_question` | RPC | 幂等注册规范化题目 + 绑定来源别名，冲突时安全返回既有 `canonical_question_id` |
| `draw_shared_pool_question` | RPC | 事务级排除 `user_question_completions` 后按条件（task_type、question_type、topic、exam_format）随机抽取共享池合规题 |
| `record_user_question_completion` | RPC | 幂等累加学员永久完成记录并写入事件表 |
| `shared_question_pool_admin_snapshot` | RPC | 计算 30 天复用命中率、可用池总量、命中/生成比、永久完成数、待审近重复对及未匹配回填数 |

## 3. 规范化指纹算法与并发控制

- **版本化指纹**（`lib/shared-question-pool/canonical.ts`）：对题干文本统一 Unicode NFKC、大小写折叠、空白与标点归一；对 Task 1 结合图表类型、归一化标签与数值摘要参与哈希，输出 `SHA-256` 稳定 ID 与 8 位十六进制 `short_code`。
- **入池合规校验**（`lib/shared-question-pool/validator.ts`）：以只读方式复用 `Task1ChartSpecSchema`、`Task1ProcessSpecSchema` 及地图校验逻辑，拒绝缺图、空题干、字段不完整的题目进入共享池，并记录 `invalid_rejected` 审计事件。
- **单飞并发去重**（`lib/shared-question-pool/pool.ts`）：同一 `(taskType, questionType, topic)` 筛选条件在未命中共享池并触发 AI 新建期间，采用内存单飞 Promise 合并并发请求，避免雪崩式重复调用 AI 生成同条件题目。

## 4. 后台管理与运营观测

- **API**：`app/api/admin/question-pool/route.ts`（需管理员鉴权），支持 `GET` 指标与追踪查询（按 `canonical_question_id`、`short_code`、`source_id` 或 `writing_record_id` 追溯）、`POST` 触发安全历史回填与近重复候选处置。
- **页面**：`app/admin/question-pool/page.tsx`，已在 `components/admin/AdminSidebar.tsx` 与 `lib/admin/admin-routes.ts` 注册入口「共享题库」。
- **测试覆盖**：`tests/shared-question-pool.test.ts`（7 项全通过，覆盖指纹稳定性、跨来源别名一致、畸形题拒入池、0-AI 池命中、永久排除、模考双任务记录及单飞并发去重）。
