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

## 2026-11-28 · 模块 02 模型、调用和对账

| 协议 | 写入和读取 |
| --- | --- |
| `model_configs` 与 `model_price_versions` | 同一模型标识下创建不可变版本。发布设置 UTC 生效时刻，回滚复制历史定义及价格成新版本。每个版本的价格写入独立价格行。加密密钥仅由服务端读取。 |
| `feature_model_bindings` | 每项业务按生效时间引用模型标识，模型自身按时刻解析有效版本。未绑定的既有业务继续使用原后台或环境配置。 |
| `ai_requests` 与 `ai_provider_calls` | 请求唯一键为账号、业务和幂等键。供应商尝试按请求、步骤、序号去重，保留输入指纹、供应商关联编号、耗时、实际 Token、原始用量和对账状态。请求及响应正文只用于执行，短期同进程回放按调用记录 ID 保存至多五分钟。 |
| `ai_usage_ledger` | 每次真实供应商调用最多一行。保留版本化价格、输入和输出成本、核实的附加费用及供应商实际账单。未核实金额为空。金额以十进制字符串返回到后台。 |
| `admin_audit_logs` 与后台 API | 沿用管理员审计。版本变更、绑定和对账 RPC 在同一事务中写审计。 `GET/POST /api/admin/models/gateway` 使用既有管理员身份及可信来源校验，快照只返回密钥状态。 |
| 能力证据与付款凭证 | `POST /api/ai/ability-evidence` 读取本人作文及跨境传输许可，返回原文引文和 UTF-16 偏移。 `POST /api/admin/models/receipt-ocr` 接收管理员上传的图片并返回有限的凭证字段。两者均要求已发布业务绑定。 |

数据库对象仅授权给 `service_role`，同时打开 RLS。调用结算由 RPC 原子处理。账号删除使账本账号引用置空。旧 `usage_records` 的估计字段继续供既有运营页面读取，真实 AI 成本从新账本读取。 [迁移](../../supabase/migrations/20261128093718_ai_gateway_usage_ledger.sql) [配置数据协议](../../lib/ai-gateway-settings.ts)

## 2026-11-28 · 模块 03 会员额度

- ai_quota_policies 保存不可变发布版本。ai_quota_billing_periods 固定实际起止、订单时间、渠道、版本和已核验金额。Stripe 履约与额度事实可在同一事务写入。
- ai_quota_open、ai_quota_claim_call 和 ai_quota_close 共用账号事务锁。网关账本保存 operation、分调用上限、结算与对账标记。ai_quota_award_referral、ai_quota_revoke_referral 提供模块 08 所需预算事务。
- GET /api/user/ai-quota 只返回认证用户本人的比例和时间。后台 GET/POST /api/admin/ai-quota 经管理员授权及可信来源校验。新数据库表启用 RLS，表和 RPC 仅授予服务角色。
- 两项既有 POST 可同时接收 Task 1/2 的 tasks 数组并返回对应 results。每项可分别成功或失败，单任务契约继续有效。 [入口](MODULE-03.md)

## 2026-11-28 · 模块 04 题目录入

- 上传识别返回 `preview`、`customTaskId` 和识别状态。确认使用 `POST /api/user/uploaded-writing-tasks/[id]`，接收核对后的文字、可选审核授权和来源网址。用户凭原有 `GET` 读取已确认题目。私人文件仍在用户所属路径，TXT 文字与图片元数据存于拥有者的上传记录。识别时的模型输出和用户确认后的题干均可审计。
- `question_upload_candidates` 存储授权、上传及来源引用、识别原件、题型、已知主题、完整度、特征、重复检测和审核状态。批次和投稿信息仅授予服务角色。对应 API 校验当前管理员以及可信请求来源。
- `question_bank_batches` 与 `question_bank_lines` 保存批次、来源行、原始资料、规范化结果、特征、预览差异和审批结果。已收录题用现有 `past_paper_questions.id`。新题保存特征向量且保护其内容版本。 `question_exam_occurrences` 与批次证据表保留同题复现、多个报道来源及回滚轨迹。
- `past_paper_questions.task1_visual_data` 可携带 `question-bank-v1` 包装。读端适配至现有 chart、map、process 和练习题类型。旧表数据继续经原先转换器进入同一图表。 `task1_general` 映射到 `task1` 的信件练习。

## 2026-11-28 · 模块 05 评估与报告

- 评分响应的 `scoring` 保存任务、原始分项、原始平均、显示分档、算法、Prompt、托管模型版本与完整度。正式任务带 `assessmentId`。快速评分预览和旧版报告不会签发可用事件。
- `writing_assessments` 为每份成功注册的评估记录原文和题干指纹、用户、任务、结果及发生时刻。绑定时保存不可变原文及题干快照，并生成 `essay_id + task_type + assessment_version` 唯一序列，过期未绑定项随评分请求清理。报告删除级联删除已绑定版本。表和当前版本视图仅服务角色可用。
- `current_writing_assessment_events` 为模块 06 暴露 `event_id, event_type, user_id, essay_id, assessment_id, assessment_version, task_type, question_id, raw_criteria, raw_overall, display_overall, annotations, occurred_at, validity`。每个论文任务仅返回当前有效版本。模考综合不另发事件。查看报告不触发写入。
- `GET/POST /api/user/writing-records/[id]/assessment` 读取本人的版本摘要或重评原文。范文请求可指定 `targetBand`，留存按任务及当前版本关联的 `modelExamples`。历史摘要 RPC 在兼容原形的 `evaluation` 投影中加入 `questionTypes`。

## 2026-11-28 · 模块 06 题目、证据与专项

| 边界 | 实际协议 |
| --- | --- |
| 技能与参数 | `writing_skills` 固定 31 项身份、名称与任务分组。 `skill_criterion_weights` 按技能、版本存教学权重。 `skill_parameter_versions` 保存管理员、时间与不可变参数版本。 |
| 题目特征 | `question_features` 以题目 UUID、算法版本和来源摘要为键，保存源更新时间、题型、主题、难度、时间、专项支持、可信度、向量及审核状态。题库导入成功后缓存待审版本。管理员可分批扫描已上架题库。推荐使用已通过、可见、来源版本一致的快照。 |
| 作文证据 | `writing_assessments` 增加服务端观察包、题型与参数版本。保存报告产生首次绑定并原子入账。 `active_skill_evidence` 与 `active_skill_errors` 提供当前有效版本。已签发的旧评估仍可读，后来重新批改可产生新版证据。 |
| 专项与档案 | `drill_questions` 保存服务端版本化题目、任务场景与答案。 `drill_attempts` 按用户和题目版本保留首次作答、提示、评分租约及结果。技能、错误与复习投影存于 `skill_evidence_events`、`error_patterns`、`error_occurrences`、`user_skill_states` 和 `review_states`。所有新表启用 RLS 并限定服务端访问。 |
| 用户端 | `GET /api/study-plan/skills` 读取本人技能与错题分组，支持本人报告筛选、发生记录分页和恢复已开专项。 `POST` 接收 `start`、`hint`、`submit`。首次答案服务器锁定，评分成功后一次性保存记录、掌握与复习。响应按需要披露题目和反馈。 |
| 管理端 | `GET/POST /api/admin/past-papers/features` 需要现有管理员身份。写入复用本站来源校验，支持 `backfill`、`review` 和发布新 `parameters`。批量回填游标按题目 ID 推进。 |
| 数据归属 | 写作记录和账户移除清理关联证据及材料化状态。若隔离栈已包含既有学习数据清除 RPC，新迁移保持原签名并一起清除专项提交、待绑定评估和状态。 |

[迁移](../../supabase/migrations/20261128210347_skill_mastery.sql) · [用户工作台](../../app/study-plan/errors/skills)

## 2026-11-28 · 模块 07 学习规划和分析

| 范围 | 协议 |
| --- | --- |
| 规划事件与诊断 | `adaptive_learning_events` 用账号、类型和 UUID 去重。`adaptive_learning_state` 关联现有活动计划并记录应用序号、计算日和算法诊断。 |
| 任务 | 沿用 `study_plans` 和 `study_plan_tasks`。新增任务算法版本及专项作答 ID。指定作文快照使用既有分题结构，稳定草稿 ID 归属任务。专项题干与答案存于 `adaptive_learning_drill_items`，只供服务角色读取。 |
| 服务端事务 | `adaptive_learning_context` 按账号读评分、旧分项、技能、复习及日程。`adaptive_learning_library` 验证公共题的发布、可见和审核版本并限制私题归属。`commit_adaptive_learning` 在账号锁内验证事件序号、设置及任务时间戳，原子替换未开始的未来任务。`adaptive_learning_task` 开始本人指定写作或专项、恢复已有专项作答或跳过。 |
| 用户 API | `GET /api/study-plan/adaptive` 提供本人计划、月历或只读分析。`POST` 保存目标、考试日、时间和学习日。`POST /api/study-plan/adaptive/tasks/[id]` 开始专项或跳过。写作任务继续走现有指定题入口。 |
| 管理 API | `GET /api/admin/adaptive-learning?userId=…` 经现有管理员授权只读原始诊断。 |
| 存量兼容 | 分项齐全的旧作文继续计入统计。旧计划活动行在更新时复用，已有任务保留真实状态。删除本人学习数据时，随计划或学习设置级联清理本模块记录。 |

[迁移](../../supabase/migrations/20261128213959_adaptive_learning_v2.sql) [模块入口](MODULE-07.md)

## 2026-11-29 · 模块 08 会员、流水和邀请

| 范围 | 协议 |
| --- | --- |
| 目录与订单 | membership_catalog 读取当前已发布的模块 03 版本。membership_orders 固定用户、环境、请求键、档位、额度版本、条款版本、金额、付款和权益期间。三档权益均以人民币分计费。 |
| 付款 | membership_order_events 按事件唯一标识去重。Checkout 通过签名 Webhook 确认，服务端重新读取 Stripe 并记录实际扣款与结算。扫码记录匹配的商户版本，人工确认写入 membership_qr_receipts。同渠道的交易号和流水号在环境内唯一。 |
| 权益与预算 | 模块 03 的 ai_quota_billing_periods 新增 membership_order 来源和已发预算。资格校验消费统一订单的当前有效期及付款状态。退款保留订单和成本。 |
| 凭证 | membership_payment_proofs 仅服务角色可访问，关联交易号、摘要、OCR 授权和私有图片。到期清理图片字段，保留最小核验记录。 |
| 邀请 | membership_invite_codes 保存稳定唯一随机码，membership_invites 保存注册后的唯一推荐关系，membership_invite_rewards 记录首单和对应接收者付款周期，使用模块 03 营销钱包及 ai_quota_referrals 入账。 |
| API | POST /api/billing/checkout 创建或继续本人订单，POST /api/billing/payment-proof 提交本人扫码凭证。GET /api/billing/membership-orders 获取本人分页订单，GET /api/billing/invitations 获取本人的邀请码和奖励。/api/admin/membership-payments 执行授权后台核验和配置。 |

[模块交付](MODULE-08.md)

## 2026-11-29 · 模块 09 公告、反馈和分享

- `site_announcements` 以公告 UUID、版本为键。包含标题、正文、范围、状态、发布时间、到期和创建人。小幅修订保留版本，发布较新版本时结束之前版本。
- `site_announcement_receipts` 唯一键是账号、公告、版本。领取函数查证 JWT 会话归属和创建时间，原子登记展示。X 或 Esc 保存关闭时间，「知道了」另记阅读时间。统计区分派送、关闭和主动确认。用户的领取及确认使用 `POST /api/user/announcements`，管理员读写通过 `/api/admin/announcements`。
- `support_feedback_events` 以请求事件 UUID 去重，记录工单、角色、操作者、公开回复、可选状态和时间。原反馈表保留历史回复及内部备注，兼容状态另新增 `awaiting_user`。双方的 `/feedback/[id]/thread` 入口分别检查本人归属或管理员权限。后台质量审核以题目版本和结论写入既有审计表。
- 成绩卡按当前本人报告投影为考试项、Overall、分项及日期。趋势沿用学习分析按 Task 聚合的真实每日分数，至少两个不同日期，最多 30 个数据点。浏览器导出 PNG，无公开记录对象或图片上传 API。

## 模块 10B 候选兼容

- 登录服务角色从 get_membership_access_state 读取已迁移及原有有效权益。仅 RPC 确认尚未部署时回退旧读路径。暂停及到期约束仍执行。实际 AI 预算必须有可核验计量周期，历史访问快照本身不会产生周期额度。
- V2 是生成、上传及写入边界。旧读 schema 保留 map-v1 常量及可识别字段。守卫允许明示的兼容行和拒绝样本。重复迁移按完整文件名及哈希核验。原始危险清理由执行计划排除，历史地图列和 JSON 属性保留。
- 阅读已有草稿、报告和模型题库继续用原始格式。已纳入历史 sync_writing_draft、原子复习、保存错误和隐私删除 RPC 的迁移与 SQL 测试。双饼图的请求要求两张饼图，无法取得可靠匹配时返回业务错误，前端可选择重试。

## 后端写入与共享池

- `POST /api/user/writing-records` 的成功响应保持现有结构。评分更新由已认证的服务端 API 完成。新的评分使用服务端回执，已有历史报告保持读取和同源同分保存。失败的校验返回 422，更新冲突返回 409。
- `pending_question_completions`、`shared_question_reservations`、`shared_question_generation_leases` 是服务端专用表。写作记录、题目载荷、Task 1 图表和公开 API 的成功响应保持 V5 结构。共享领用服务留存兼容的 canonical ID，题目特征增加服务端元数据。 [验收](../backend-algorithms/ALGORITHM-TRACEABILITY.md)

## 后端算法业务闭环

- `writing_submission_attempts` 保存用户、单 Task、稳定 attempt UUID、草稿范围、可信规范题 ID、原文及服务端时间。首次有效调用在同一事务写完成，再申请评分租约。成功回执绑定 attempt；失败释放租约，重试读同一 attempt。显式清除学习数据及账号删除一起清理。
- `POST /api/ai/evaluate` 向后兼容当前请求形状，新增可选 `questionId`、`draftId`，返回附加 `attemptId` 或双 Task ID。快速评分仍保持预览行为。单篇、模考及旧版学习计划的自动出题先校验服务端永久完成。真题自主访问与已绑定草稿原题继续可用。
- `question_identity_v2` 可映射至同内容的旧 ID，`historical_question_identity_links` 保留纠正后的排除关联。两表启用 RLS，仅服务角色可读写。认证和审核通过的管理端批量回填按来源游标与历史提交游标运行。 [候选验收](../backend-algorithms/FINAL-CLOSURE.md)
