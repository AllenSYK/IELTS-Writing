# BKT 校准

生产参数仍使用专家先验，未拟合真实用户数据。前向复盘只用预测时刻前的训练记录。在同一时刻出现的多个事件先预测，再更新。验证标签取有实际结果的独立首答。统计 Brier、Log Loss、AUC 和十档概率校准，单一标签的 AUC 为空。

```sh
python3 research/algorithm_reference/calibration.py /absolute/path/to/deidentified-dataset.json
```

JSON 包含 `metadata.source`、`metadata.window`、带时区的 `metadata.holdout_start`。事件包含匿名 `learner`、稳定 `id`、`skill`、`at`、`observed`、`reliability`、`independent`、可选 `choices` 与 `feedback`。比较固定 .5、平滑历史正确率、传统 BKT、带遗忘 BKT 及完整证据加权 BKT。当前只有合成向量和演练样本。

[参考实现](../../research/algorithm_reference/calibration.py) [真实数据验收](ALGORITHM-CALIBRATION-PLAN.md)
