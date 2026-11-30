# 作文与题目完成校验

有效保存的作文以 `(user_id, attempt_id, task_type)` 唯一键计数，模考分别按两题完成。回执取 `evaluation.scoring.assessmentId`。重评保存新版评分，同一次原始尝试只增长一次。历史回填使用 `submitted_at,id` 游标；无稳定身份的题记录待核对。缺失必要输入的草稿没有计数。

可信保存后，同一事务登记待处理记录。正常 API 同步记录完成并移除待办。中断时，自动选择路径先补偿写入再读取限制；单轮最多处理 20 条，积压时返回可重试状态。已保存的失败作文仍可记录题目完成。当前客户端完全失败时仅留草稿，这个路径没有服务端保存后的完成事件。接入需要现有客户端在第一次提交时传入稳定尝试 ID 和题目身份，后端才能安全保存失败尝试并和重试归并。

数据库和 API 都有回放证据。历史仅存在浏览器的无回执评分不进入新的可信分数写入，已有服务端历史报告仍按原数据读取。

[完成实现](../../lib/shared-question-pool/completions.ts) [SQL 验证](../../supabase/tests/backend_algorithm_integrity.sql) [HTTP 验证](../../tests/audit/backend-algorithm-api.mjs)
