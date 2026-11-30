# 数据库权限和事务审计

| 对象 | 写入边界 | 本轮证据 |
| --- | --- | --- |
| 写作记录及评估 | 本人查询与删除沿用 RLS。可信 API 写，比较请求键与 `updated_at`。数据库触发器锁定所有者并核对回执、来源哈希和分项版本。 | 本地 HTTP 未登录和无回执拦截、请求 ID 重放。SQL 确认普通 JWT 无写权限，跨所有者更新失败。 |
| 技能、专项、排程 | 稳定事件唯一键、专项首次作答、重评、DB ACL 和事务验证。计划提交与共享领用共享按用户的事务锁。 | `writing_skill_mastery.sql`、`adaptive_learning_v2.sql`、历史迁移和 API 入口测试。 |
| 规范题、完成、待办和租约 | 应用服务角色，显式 grants。新表启用 RLS，新 RPC 使用 `SECURITY INVOKER` 和空 search_path。领取检查已完成、活跃计划和未同步尝试。 | 完成重放、越权阻断、8 连接唯一放行、不同用户可复用。 |
| AI 调用和会员额度 | 受版本约束的服务端价格、调用结算、预留锁、资金钱包及付款验证。 | 现有隔离 SQL 和网关单测。 |
| 历史及恢复 | 新迁移扩展，不覆盖评分、订单、价格及作答历史。 | 从空库和本地冷备恢复出相同目录；合成旧数据 6 类保全。 |

Supabase 的 [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) 和 [数据库函数](https://supabase.com/docs/guides/database/functions) 指南用于核对公开表和 RPC 权限。既有回执、历史写入触发器和业务恢复函数的部署前检查仍要求核对托管目录与精确候选。只读目录已确认本次迁移尚未应用于现有预览或正式库。

回退候选时应先确认旧应用依赖的写权限与候选迁移是否兼容。为维持回执防护，应优先前向修复或使用能通过可信 API 写入的应用版本。测试环境缺少真实客户、真实账本及模型。生产迁移、备份申请和任何付费操作未发起。

本地 Supabase Advisor 在基线和候选各发现四条相同的既有警告。三条属于 `privacy_consents` 的 RLS 调用计划，一条属于 `set_updated_at` 的 search_path。候选新增警告为零。 [顾问证据](verification.json)
