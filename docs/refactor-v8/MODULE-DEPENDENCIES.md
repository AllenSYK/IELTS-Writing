# 模块依赖与实施顺序

模块 00 提供系统索引、数据库基线、业务行为、Task 1 锁定指纹和性能/测试证据。模块 01–09 的正式范围及顺序以各自用户指令为准。下图登记已确认的业务前置关系。

```mermaid
flowchart TD
  Audit["00 · 审计基线"] --> Data["会话、权限与数据库验证"]
  Audit --> Shell["应用壳、主题和组件"]
  Audit --> Charts["Task 1 保护与图表回归"]
  Data --> Bank["真题导入、出题、上传"]
  Data --> Membership["会员、额度、支付和后台"]
  Charts --> Bank
  Shell --> Writing["写作、计时和草稿"]
  Bank --> Writing
  Membership --> Writing
  Writing --> Reports["批改、历史和报告"]
  Reports --> Errors["错题和复习"]
  Reports --> Analytics["画像、统计和分析"]
  Errors --> Planner["诊断、分配与滚动规划"]
  Analytics --> Planner
  Bank --> Planner
  Planner --> Integration["10 · 集成验收与统一发布审核"]
  Charts --> Integration
  Membership --> Integration
  Shell --> Integration
```

| 前置 | 交接验证 |
| --- | --- |
| 数据库与认证 → 业务写入 | 对齐迁移，复核服务角色、匿名和跨用户权限，验证会话刷新、退会、账号切换和隐私约束。R01、R02 优先处理。 |
| 应用壳和样式 → 工作区 | 保留导航、快捷入口、键盘操作、焦点、空/加载/错误态和移动滚动。共享变量改动触发 Task 1 逐图比较。 |
| 题库/生成/上传 → 编辑器及规划 | 固定题型清单、发布可见口径、已分配题快照及回退语义。R04、R05、R06 随对应模块核对。 |
| 草稿与记录 → 批改、错题和分析 | 保留旧 JSON 字段、用户归属、部分成功、幂等键、修订和旧报告链接。PDF 入口与权益在修改前核实。 |
| 诊断与能力 → 任务调度 | 共享可信数据样本及参数。验证近程/长期权重、任务来源、重复题排除与计划恢复。 |
| 支付与运营 → 全站门槛 | 复用会员有效期的统一证据。用 Stripe Sandbox 逐次核对异步支付、订阅、试用、退款/拒付及运营授权。 |
| 模块 10 → 统一发布 | 运行 [发布验收清单](RELEASE-CHECKLIST.md)，按总控等待用户明确部署确认。 |
