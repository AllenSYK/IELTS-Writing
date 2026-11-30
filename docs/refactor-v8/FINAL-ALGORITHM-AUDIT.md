# V8 最终算法源码审计

逐项参照仓库可核实的模块 05、06、07 验收与总控要求。原始任务消息中超出仓库记录的条目待提供原文核对。算法参数本轮沿用已实现版本。校准和业务效果仍待真实匿名历史。

| 要求 | 实际代码与实体 | 数学、版本及测试证据 |
| --- | --- | --- |
| 评分、模考与旧报告 | [calculateTaskScore 与整卷评分](../../lib/ielts-scoring.ts)，[报告绑定](../../lib/writing-assessment-server.ts)，`writing_assessments`、`current_writing_assessment_events` 等见[存储迁移](../../supabase/migrations/20261128173000_writing_assessment_versions.sql) | 四项等权均分，模考按原始分 1:2 后取半分。原文引用与编辑位置验证。评分 `ielts-writing-raw-v1`，5/6 的 Prompt 和证据输出版本见 [ALGORITHMS](ALGORITHMS.md)。[模块 05 测试](../../tests/module05-assessment.test.ts) [评估 SQL](../../supabase/tests/writing_assessment_versions.sql) |
| 31 项能力及 IELTS 维度 | [WritingSkills](../../lib/skill-mastery/catalog.ts)，`writing_skills`、`skill_evidence_events` 由 [能力迁移](../../supabase/migrations/20261128210347_skill_mastery.sql) 固定 | 11 个 Task 1、11 个 Task 2、9 个共用技能，目录 v1，每项维度权重和为 1。先映射评分缺口，再用 1/12 或 1/6 加权，不另计技能分。[目录测试](../../tests/module06-skills.test.ts) |
| 题目特征向量 | [buildSkillFeatures](../../lib/skill-mastery/features.ts)、[题目审核和缓存](../../lib/skill-mastery/question-bank.ts)，`question_features` | `writing-features-v1`，31 维，激活值 0、.25、.5、.75、1，人工难度 .25/.50/.75，默认 .50。读取现有图表、信件和议论文题型。[特征测试](../../tests/module06-skills.test.ts) |
| BKT 先验、遗忘、似然及学习 | [writing_bkt_step、replay_writing_skill](../../supabase/migrations/20261128210347_skill_mastery.sql)，`skill_parameter_versions`、`user_skill_states` | `bkt-v1`，p0=.5，g=.10 或 1/选项数，s=.12，l=.08，H=60 日。时差遗忘 `p×2^(-Δt/H)`，在 logit 上加 `r×[e ln((1-s)/g)+(1-e)ln(s/(1-g))]`，专项学习再加 `(1−p_obs)×l×r×e`。现场回放含顺序和版本。[SQL](../../supabase/tests/writing_skill_mastery.sql) |
| 有效证据和重评 | [buildEssayEvidence](../../lib/skill-mastery/essay-evidence.ts)，[apply_writing_skill_assessment](../../supabase/migrations/20261128210347_skill_mastery.sql) | 同篇技能观察合成、原文定位及错误类别去重，`n_eff=Σr`，置信 `1−exp(−n_eff/3)`。提示折减 .55。现行评估重建技能状态。模型及参数版本随事件保存。[证据测试](../../tests/module06-skills.test.ts) [SQL](../../supabase/tests/writing_skill_mastery.sql) |
| 掌握及独立迁移 | `replay_writing_skill`、`read_writing_skills`，[技能工作台](../../app/study-plan/errors/skills/SkillWorkspace.tsx) | 概率 ≥.80、最近一次独立错答后 3 道独立正确题、≥2 UTC 日期且 ≥7 日，至少一次自由改写、段落或整篇迁移。提示与重复练习不满足独立条件。[SQL](../../supabase/tests/writing_skill_mastery.sql) |
| 间隔复习 | [replay_writing_review](../../supabase/migrations/20261128210347_skill_mastery.sql) 和 [scheduleLearning](../../lib/adaptive-learning/schedule.ts) | 阶梯 1/3/7/14/30 天，错答回到初始阶段，部分正确和提示保守调整，已到期项优先占用可用时段。[复习 SQL](../../supabase/tests/writing_skill_mastery.sql) [排程测试](../../tests/module07-adaptive.test.ts) |
| 难度、排序、重复和探索 | [skillFocus、rankCandidate、scheduleLearning](../../lib/adaptive-learning/schedule.ts)，`adaptive_learning_state` 、`adaptive_learning_library` | `adaptive-writing-v2`，目标难度 clamp(M+.10)，高斯 σ=.25。技能收益、复习倍率、时间、置信和新颖度参与排序，探索加权 .02，重复惩罚 .03。最近 28 日题型、主题曝光和覆盖影响新颖度，14 天精确去重。探索周软预算 .15，同类近似检索和到期任务优先级均有源码。[模块 07 测试](../../tests/module07-adaptive.test.ts)；单独固定种子的探索选择与交互效应仍待更完整样本。 |
| 八维约束优化 | [currentAbility](../../lib/adaptive-learning/scoring.ts)、[optimizeWritingTarget](../../lib/adaptive-learning/target.ts)，`adaptive_learning_state.snapshot` | 八原始维度，掩码与半分加权和为 DP 状态。原始小数保留，以分项增量、置信/临考风险、≥7 难度及平衡惩罚最小化成本。短期信号使用 14 天半衰期。不可达时保守阶段或证据不足。[目标测试](../../tests/module07-adaptive.test.ts) |
| 时间约束和动态日历 | [scheduleLearning](../../lib/adaptive-learning/schedule.ts)、[refreshAdaptivePlan、adaptiveCalendar](../../lib/adaptive-learning/server.ts)，`study_plan_tasks` 和 `adaptive_learning_state` | 本地滚动 14 日、周偏好、可用分钟、考试截止、现有任务占用和 20/40/60 分钟不可分任务。事件发生后重新求解并用 revision 提交，日历保留错过的历史。[排程测试](../../tests/module07-adaptive.test.ts) [事务 SQL](../../supabase/tests/adaptive_learning_v2.sql) |
| 14 天统计 | [learningAnalytics](../../lib/adaptive-learning/scoring.ts)、[adaptiveOverview](../../lib/adaptive-learning/server.ts) | 相邻 14 本地自然日，按任务、评分器、Prompt、模型、模考和训练方式分组。每侧至少两篇，缺失维度为空。旧诊断汇总保留自己的权重和窗口。[统计测试](../../tests/module07-adaptive.test.ts) |
| 幂等事件、任务和专项反馈 | [commit_adaptive_learning、adaptive_learning_task](../../supabase/migrations/20261128213959_adaptive_learning_v2.sql)，`adaptive_learning_events`、`drill_attempts` | 用户锁、证据事件复合唯一键、版本/修订条件和任务归属。专项首答锁与正常重试通过。[模块 06 SQL](../../supabase/tests/writing_skill_mastery.sql) [模块 07 SQL](../../supabase/tests/adaptive_learning_v2.sql) |

## 校准与限制

- 合成回放仅得到 1 次匹配、1 对可比较作文、Brier 0.3025。模型精度、真实提分或概率校准仍无可推广结论。
- 完成真实回测需有权限的去标识序列，保留原始事件发生时间、当时可见记录和重评版本，以时间前推训练／验证，分别报告覆盖、未匹配率、Brier 与校准曲线、独立错答复发及分数效果。待管理员批准样本、用途和保留期。
- 缺证据分数的空态、置信度、收缩到先验和不足时的保守阶段已有实现。未定位独立的管理员可配置算法停用开关。上线前需为托管验证设置可控切换和回退，当前尚无该门槛通过证据。
- Git 候选包含原有旧规划读写与新算法两套路由。旧诊断和分配属于历史计划兼容，V8 页面调用 `/api/study-plan/adaptive` 并消费上述 SQL。需在一条已登录托管旅程验证事件进入新版计划和日历。[数据协议](DATA-CONTRACTS.md)


## 2026-11-30 · Antigravity 接管深度复核（代码与规范偏差及开放风险）

经逐行复核算法源码、数据库迁移与 [ALGORITHMS.md](ALGORITHMS.md)，补充登记以下真实差异与生产上线前必须确认的开放项：

1. **技能掌握跨日时区已同步升级**：
   - `supabase/migrations/20261130060000_shared_question_pool_and_completions.sql` 已将 `private.replay_writing_skill` 中的独立自然日计数从 `AT TIME ZONE 'UTC'` 修正为 `AT TIME ZONE 'Asia/Shanghai'`，使全站学习自然日口径完全一致（待托管数据库重放验证）。
2. **代码与规范文档的既有版本/边界差异（需业务签核）**：
   - **Prompt 版本标注偏差**：[ALGORITHMS.md](ALGORITHMS.md) 文档中记录评分 Prompt 版本为 `strict-rubric-v6`，而当前业务源码实际运行版本为 `strict-rubric-v7`（未在本轮私自篡改评分模型逻辑，需在生产签核前同步文档或确认版本）。
   - **滚动窗口配额边界公式**：额度判定源码现行判断存在 `usedPercent >= 100` 与 `used + allowance > ceiling` 的边界语义差异（属模块 03 既有实现，建议在正式上线前结合压测确认是否允许最后一笔轻微溢出）。
   - **邀请奖励 `livemode = false` 门槛**：历史迁移 `20261129010933` 中邀请奖励触发条件包含 `livemode` 门槛约束，上线前需结合真实 Stripe 生产模式与测试模式核对触发逻辑。
3. **共享题库跨来源永久去重与自适应选材联动**：
   - `lib/adaptive-learning/server.ts`、`lib/question-selection.ts`、`lib/study-plan/materialize.ts` 已接入 `loadUserCompletedCanonicalIds()`，永久排除学员已完成题目（不再仅依赖 14 天精确去重窗口）。
4. **维持开放的生产校准阻塞项**：
   - 真实匿名历史序列回测（覆盖率、Brier 校准曲线、复发率与提分效果）与后台可配置算法停用总开关仍未在生产数据上完成验证，继续作为生产发布阻塞项保留在 [RELEASE-CHECKLIST.md](RELEASE-CHECKLIST.md)。
