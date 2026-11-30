# 算法需求追踪矩阵

[本轮最终闭环矩阵和托管证据](FINAL-CLOSURE.md)更新了自动出题、失败恢复、指纹及权限的验收状态。以下保留独立数学审查的基线记录。

生产列指候选分支的实际运行源码。本地验证包含合成用例、Next 生产构建及独立 PostgreSQL，托管候选和真实教学效果的状态逐项列明。

| 原始定义与参数 | 服务入口和实现 | 持久化 | 数学与业务验收 |
| --- | --- | --- | --- |
| Task 1 与 Task 2 四维等权，Writing 按 1:2，`floor(2x+.5)/2` | `/api/ai/evaluate`、写作提交、重评，`lib/ielts-scoring.ts`、`lib/trusted-writing-submission.ts` | `writing_records`、`writing_assessments`、当前评估事件 | Python 32 组对照。Next 保存与重放，SQL 回执、防跨账号、模考重评。保留历史未签报告的已存分数。 |
| Rubric、原文证据、有限重试、`strict-rubric-v7` | `lib/ielts-evaluation.ts`、`issueWritingAssessment` | 评估版本、来源哈希、模型及 Prompt | 结构、原文与版本用例；Task 1 来源图表作为提示上下文。图表语义评分的人工正确率待校准。 |
| 31 个稳定 ID，11+11+9，技能映射权重和为 1 | `lib/skill-mastery/catalog.ts`、`skillFocus` | `writing_skills`、映射表与版本 | 全目录断言，11 个 Task 2 分量独立复现；错 Task 技能贡献归零。 |
| F 值 0/.25/.5/.75/1，确定性构造，公开真题审核优先 | `buildSkillFeatures`、`adaptive_learning_library` | `question_features`、`canonical_questions` 的特征版本和来源 | 31 维、版本与兼容测试。已领取 AI 题优先使用缓存。首次未选题库的旧内置题为即时确定性计算。 |
| 逐事件遗忘半衰期 60 日，p0=.5，g=.10 或 1/n，s=.12，l=.08 | `private.writing_bkt_step` 和 `replay_writing_skill` | `skill_parameter_versions`、`skill_evidence_events`、`user_skill_states` | 70 个 Python 对照向量；端点、零可靠性修复。旧假设仍属专家先验。 |
| 同篇同技能聚合、置信度 `1-exp(-n_eff/3)`、掌握阈值 .8 | `buildEssayEvidence`、评估收集触发器和技能读取 | 同篇每技能一条活动证据，重评可追溯 | 重复、重评、原文定位和矛盾证据对照。至少三题、两北京日期、七天跨度和一次迁移。 |
| 首次作答锁定，间隔 1/3/7/14/30 日 | 专项作答和 `replay_writing_review` | `drill_attempts`、`review_states` | SQL 练习、错答、并发及幂等套件。既有立即首次错题提醒及保守提示规则。 |
| 14 日半衰期八维估计；可比相邻 14 日窗口各 Task 至少 2 篇 | `currentAbility`、`learningAnalytics`、`adaptiveOverview`、`/api/analytics/export` | 版本化评估和兼容历史 | Python 8 维和 14 日 Writing 变化对照。按北京自然日，模考分项去重，样本不足为空。 |
| 八维目标优化，原始基线及半分档，任务权重 1:2 | `optimizeWritingTarget`、`/api/study-plan/adaptive` | `adaptive_learning_state.snapshot` | 8 组 Python 穷举；高目标、无数据、原始分数和动态阶段。 |
| 技能贡献 V、置信收缩 M、复习紧迫 R、难度高斯 H、推荐 P | `lib/adaptive-learning/schedule.ts` | `study_plan_tasks.training_reason` | 独立排名向量、复习优先、确定性平局。15% 为周探索软额度。 |
| 每日、每周、考试日期、历史及在做任务约束 | `scheduleLearning`、`commit_adaptive_learning` | 学习计划、任务、版本及事件 | Python 日历容量约束和 SQL 计划事件。客户端随机内置抽题仍受既有调用契约限制。 |
| SHA-256 题目身份、候选减完成及占用 | AI 出题 API、学习规划及旧版服务端候选；`lib/shared-question-pool` | canonical、来源别名、完成事件、题目占用、生成租约 | 两类指纹与 8 连接并发领取验证，公开复用零网关调用。V1 指纹语义兼容细节见题库文档。 |
| 作文提交分 Task 幂等；数据库状态可重试 | `/api/user/writing-records`、`record_user_question_completion` | 待办、稳定尝试键和永久完成记录 | Next 重放同一尝试，SQL 重放与角色保护。完全失败且仅停留在草稿的流程待接入。 |
| 实际输入/输出 Token × 价格版本 | `lib/ai-gateway.ts`、`ai_begin_call`、`ai_finish_call` | `ai_provider_calls`、`ai_usage_ledger` | SQL 账本与缺失 usage 待核对用例。候选未产生供应商费用。 |
| PFBRM、5/24/168 小时及周期上限 | `ai_quota_preview`、`ai_quota_snapshot`、`ai_quota_open` | 政策、周期、扣费、预留与对账 | Decimal 安全预算及 SQL 滚动阈值对照，四项误差为 0。已签发策略保持自身预算。 |
| 可信支付、扫码安全条件、长期邀请码与双方奖励 | 签名 webhook、`membership_verify_qr`、`membership_activate_invite_rewards` | 订单、付款证明、邀请奖励和营销钱包 | 现有隔离 SQL 和后端单测通过。正式付款开关、正式奖励及历史账本对账待验证。 |

性能指标与样本规模见 [性能报告](ALGORITHM-PERFORMANCE.md)。测试输入、参考结果、实际值和误差见 [机器证据](verification.json)。
