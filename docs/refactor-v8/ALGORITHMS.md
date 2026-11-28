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
