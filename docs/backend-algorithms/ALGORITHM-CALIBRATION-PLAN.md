# 真实数据与校准计划

| 实验 | 数据与切分 | 指标及对照 |
| --- | --- | --- |
| AI 写作评分 | 匿名题目、作文、Task、Rubric 维度、评委与模型版本，按用户和时间分开，盲评一致后保留冲突评级 | MAE、RMSE、Mean Bias、Exact、Within .5、QWK，另算人工一致性和质量标注，按 Task、维度与分数段 |
| BKT | 去标识的首次作答、来源、可靠性、反馈、选项数及版本，前向留出时间段 | Brier、Log Loss、AUC、校准曲线，比较固定、历史、传统、遗忘和完整模型 |
| 自适应推荐 | 真实、可区分的推荐曝光与完成事件，按用户留出；线上效果需要经批准的随机对照 | 随机、固定、弱技能优先、完整推荐，比较下一次正确率、分数提升、时间收益、长期保持与完成率 |
| 共享题库 | 按日期、Task、选择条件聚合的请求、复用、拒绝、AI 调用、Token 结算和时延 | 命中率、P50/P95、重复率、有效率、真实成本及启用前后同类请求对照 |

人工评级 JSON 使用 `ratings` 数组，行至少含 `task`、`dimension`、`human`、`machine`。使用 [校准脚本](../../research/algorithm_reference/calibration.py) 输出按组评分一致性。训练与验证边界、数据出处、时间区间、样本丢失、规模和分组效果随结果一起记录。当前参考数据为合成样本，参数保持专家先验，真实教学效果尚未验证。

同一脚本可接收 `recommendations` 和 `pool`。推荐记录提供 `learner`、`arm`，可带 `minutes`、`completed`、`gain`、`next_correct`、`retention`。题库记录提供 `cohort`、`success`、`reused`、`model_attempts`、`provider_calls`、`rejected_attempts`、`duplicate_attempts`，可带 `latency_ms` 与 Decimal 字符串 `cost_cny`。报告附样本覆盖，缺账单返回空。研究分组按实验分配，汇总本身不作因果推断。
