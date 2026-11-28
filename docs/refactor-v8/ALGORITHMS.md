# 算法规范

本页登记当前代码入口和重构约束。各模块实现时在此记录实际采用的输入、参数、计算规则、降级条件和对应测试。

| 范围 | 当前代码入口 |
| --- | --- |
| AI 评分输入、Rubric 和输出校验 | [ielts-evaluation.ts](../../lib/ielts-evaluation.ts) |
| Band 计算与完整模考合成 | [ielts-scoring.ts](../../lib/ielts-scoring.ts)、[writing-evaluation.ts](../../lib/writing-evaluation.ts) |
| 学习统计和能力诊断 | [learning-analytics.ts](../../lib/learning-analytics.ts)、[study-plan-diagnosis.ts](../../lib/study-plan-diagnosis.ts) |
| 会员访问判定 | [访问状态](../../lib/web-license/access.ts) |

初始化时的工作区另有尚未提交的算法实现。学习任务分配和滚动调整见 `lib/study-plan/` 及 `docs/adaptive-study-planner.md`。错题专项评估和保存见 `lib/error-notebook-review.ts` 与 `lib/error-notebook-persistence.ts`。会员权益合并见 `lib/billing/entitlements.ts`。后续模块开工前重新核实这些文件的状态。

分数、统计、能力画像、错题掌握程度、推荐策略、学习计划和额度使用真实数据及可复现的计算规则。额度、成本、会员权益和学习任务调度由确定性程序计算。现有参数从相应实现和测试核实，变更参数时记录生效条件和兼容方式。

## 2026-11-28 · 模块 00 实测代码基线

| 规则 | 审计时工作树 |
| --- | --- |
| 评分 | 四项分数等权均值，按 0–9 范围及 0.25、0.75 两阈值取半分。完整模考总分为 `roundToHalfBand((Task1 + 2 * Task2) / 3)`，保留两份独立评分及原文定位。 [评分实现](../../lib/ielts-scoring.ts) |
| 出题 | 出题 Prompt 每次最多 4,000 completion tokens，单次超时 60 秒。浏览端按用户、草稿和参数复用在途请求，额外维护 20 条短历史。服务端题库领用与原始生成共存。 [服务端](../../lib/writing-prompt-generation.ts) [浏览端](../../lib/writing-question-generation.ts) |
| 诊断 | 分任务拆出已批改记录和模考分项。证据权重为 `2^(-ageDays / 30)`，近 90 天样本以 3/6 条作为中/高置信参考，已归类问题按作文去重。 [诊断](../../lib/study-plan-diagnosis.ts) |
| 学习计划 | 无考试日期默认 28 天，有有效日期限定 1–84 天。滚动视窗含今天及后六天。分配按可用时间、用户设置、Task 2 权重、能力缺口与近期表现确定，题目装配再按来源比例和可用性选取。 [窗口](../../lib/study-plan-window.ts) [分配](../../lib/study-plan/allocator.ts) [滚动](../../lib/study-plan/rolling.ts) |
| 分析汇总 | 旧汇总函数以记录计算 7、30 天练习量和最近 5、10 篇均分，目前仅有测试导入。现行规划刷新用能力诊断及历史表写快照，再尝试滚动更新。 [实时分析](../../lib/study-plan-live-analysis.ts) [刷新](../../lib/study-plan-analysis-refresh.ts) |
| 权益 | 浏览器会员门槛消费服务端权益快照，权益来源包括订阅、预付、试用、管理员赋权与历史激活。用量记录与访问快照有独立写入。 [权益](../../lib/web-license/access.ts) [记账](../../lib/ai-usage.ts) |

模块 00 记录既有行为及测试，业务算法和参数均未改动。
