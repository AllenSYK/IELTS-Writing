# 数据协议

本页索引当前工作区可核实的类型、校验和迁移。各模块在此记录实际变更及兼容方式。生产数据库的已应用迁移须另行核验。

| 边界 | 当前依据 |
| --- | --- |
| 通用题目与 Task 1 图表输入 | [WritingQuestion](../../lib/ielts-questions.ts)、[图表 schema 与渲染分派](../../lib/task1-chart-schema.ts)、[地图校验](../../lib/validators/mapSchema.ts)、[流程图 schema](../../lib/process-schema-v2.ts) |
| 真题 | [真题迁移](../../supabase/migrations/20260623120000_study_plans_and_past_papers.sql)、[真题适配](../../lib/past-paper-practice.ts) |
| 作文记录、批改和草稿 | [记录与批改类型](../../lib/writing-record-types.ts)、[记录持久化](../../lib/writing-record-persistence.ts)、[草稿迁移](../../supabase/migrations/20260621100700_draft_limits_and_full_test_drafts.sql) |
| 学习规划与错题 | [规划类型](../../lib/study-plan-types.ts)、[规划迁移](../../supabase/migrations/20260623120000_study_plans_and_past_papers.sql)、[错题类型](../../lib/error-notebook-types.ts) |
| 会员权益与订单 | [现有支付与账单规则](../stripe-billing.md) |

初始化时工作区尚未提交的协议变更包括会员权益、自适应学习规划、AI 题库与领用记录、草稿同步和错题复习原子写入。对应迁移分别为 `20261104041614_admin_membership_entitlements.sql`、`20261109201950_adaptive_study_planner.sql`、`20261113053629_ai_writing_question_bank.sql`、`20261126013750_protect_learning_data_and_draft_sync.sql` 和 `20261126054527_save_error_review_atomically.sql`。后续模块开工前重新核实这些迁移的状态。

Task 1 新题库通过适配器产出现有 `Task1Visual` 接收的 `chartType`、`chartSpec`、`mapSpec` 或 `processSpec`，并校验对应类型。历史题目、原有生成逻辑以及绘制组件内部继续使用现有协议。

数据库以仓库迁移和 [Supabase 测试](../../supabase/tests/)为本地核对依据。改动需明确影响的旧数据、调用方、用户归属检查、RLS、管理员权限及安全前向修复路径。

## 2026-11-28 · 模块 00 核实

[生产只读目录](DATABASE-BASELINE.md) 保存了查询时字段、约束、索引、RLS、函数签名与版本差集。观察到的 62 个仓库迁移文件包含两个重复版本，生产登记 32 个版本。是否等效以实际表、函数、权限与事务行为核对。Task 1 专用字段、历史快照与渲染指纹见 [保护范围](TASK1-PROTECTION.md)。本模块没有 API、迁移或数据写入变更。

## 2026-11-28 · 模块 01 浏览器协议

应用和管理员共用可取消、带期限的请求传输层，沿用各自接口的业务响应封装。用户 SWR 键包含账号标识，切换账号时使前一账号的缓存失效。管理员缓存按登录账号创建。新增 `sessionStorage` 范围键 `ielts-writing-route-state-v1:<route>:<field>:user:<id>`，存小型界面状态及滚动位置。用户明确退出时清理该账号临时缓存，失效会话期间的本地写作内容按原草稿标识写入。学习规划作业恢复使用账号键。已保存的旧无作用域标志只作为向当前登录账号的接口查证是否有作业的提示。API 路径、JSON 数据协议、数据库字段、表、策略和迁移无改动。 [缓存](../../components/performance/UserPerformanceProvider.tsx) [界面状态](../../lib/use-route-state.ts) [浏览器清理](../../lib/user-storage.ts)
