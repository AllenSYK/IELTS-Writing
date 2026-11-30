# 自适应推荐

`V_i=Σ A_ik W_k max(0,x_k-b_k)/9`。置信度把掌握概率收缩至先验，`M_i=c_i p_i+(1−c_i)prior_i`。到期逻辑独立于目标差距。紧迫度为 `R_i=1+.5 clamp(overdue/interval,0,1)`。

`M_q` 取题目特征加权均值，目标难度为 `clamp(M_q+.1,0,1)`，高斯宽度 .25。推荐分是 `H_q×Σ F_qi V_i (1−M_i) R_i /(T_q/10+.1)+.02U_q−.03D_q`。探索来自覆盖和题型主题的新颖程度，重复惩罚按近期精确或已达阈值的文本重合衰减。周软额度约 15%，保留允许离散小任务的最低 10 分钟选择。

排序在同分时使用稳定题目 ID。候选排除来自实际完成和占用、活跃计划和题库质量。计划开始的续作入口保留既有任务。历史客户端直接调用内置练习题入口仍需独立服务端接入验证。

[生产排序](../../lib/adaptive-learning/schedule.ts) [独立排名向量](../../research/algorithm_reference/verification_vectors.py)
