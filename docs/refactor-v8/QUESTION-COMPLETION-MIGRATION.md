# 历史作文完成记录回填与数据库迁移兼容说明

## 1. 迁移文件与安全边界

- **迁移路径**：`supabase/migrations/20261130060000_shared_question_pool_and_completions.sql`
- **绝对非破坏性原则**：
  - 仅执行 `CREATE TABLE IF NOT EXISTS`、`CREATE INDEX IF NOT EXISTS`、`CREATE OR REPLACE FUNCTION` 与新增 `AFTER INSERT OR UPDATE` 兜底触发器。
  - **绝不**修改、截断、覆盖或删除既有 `writing_records`、`writing_drafts`、`past_papers`、`study_plan_tasks` 或任何用户历史数据。
  - 所有新建表开启 `ROW LEVEL SECURITY`，仅允许 `service_role` 访问，零客户端越权风险。

## 2. 历史作文完成记录回填机制

1. **实时同步路径**（`app/api/user/writing-records/route.ts`）：
   - 每次有效提交落库（`processing_status !== 'failed'`），同步调用 `recordWritingRecordCompletions()`：
     - 单题（`task1` / `task2`）：解析并注册 `canonical_question_id`，写入 `user_question_completions`；
     - 完整模考（`mock`）：分别解析并独立记录 `components.task1` 与 `components.task2` 两道规范化题目的永久完成记录。
2. **数据库兜底触发器**（`trg_writing_records_auto_completion`）：
   - 对非 `failed` 的 `writing_records` 写入做幂等兜底，确保即便通过历史或后台路径写入记录也不会遗漏。
3. **管理员按需安全回填**（`backfillUserCompletionsFromWritingRecords` + `POST /api/admin/question-pool`）：
   - 分批扫描历史已完成 `writing_records`，依次尝试按既有 `questionId` / `pastPaperId` 别名匹配 -> 题干与图表规格重新规范化指纹匹配。
   - **宁缺毋滥策略**：对缺少题干文本或图表关键字段、无法安全归类的极早期残缺记录，绝不伪造题目或静默丢弃，而是幂等写入 `question_completion_backfill_unmatched`（保留 `writing_record_id`、`user_id`、`reason`、`sample_payload`），供后台人员逐条复核。

## 3. 上线前托管迁移执行要求（当前未触碰生产）

- 本轮严格遵守总控禁令，**未对生产数据库执行任何迁移或回填**。
- 在用户批准进入托管预发布验证阶段后，应按顺序执行：
  1. 在隔离 Staging Supabase 完整重放迁移 `20261130060000_shared_question_pool_and_completions.sql`；
  2. 验证 7 张表 RLS 策略拒绝 `anon` 与普通 `authenticated` JWT 直接读写；
  3. 触发一次管理员回填并核对 `question_completion_backfill_unmatched` 数量与抽样结果；
  4. 生产执行前完成冷备与 `MIGRATION-RECONCILIATION.md` 全量版本对账。
