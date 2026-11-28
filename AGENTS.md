# 空与梦 IELTS Writing 2.0 重构

[总控规范](docs/refactor-v8/MASTER-SPEC.md)是重构的仓库内权威来源。每个模块开工前重新读取总控规范、用户指定的模块指令、[进度记录](docs/refactor-v8/PROGRESS.md)、[算法规范](docs/refactor-v8/ALGORITHMS.md)和[数据协议](docs/refactor-v8/DATA-CONTRACTS.md)。动手前核实当前分支、未提交改动、相关代码、迁移和测试。

每个模块都要先读取项目内的 [modern-web-guidance](.agents/skills/modern-web-guidance/SKILL.md)，按原版技能的适用范围、检索、应用和验收流程执行。涉及 Web UI、CSS 或客户端 JavaScript 时，先检索并读取对应指南，再实现。

仅执行用户指定的模块。工作区已有改动必须保留，提交时限定本模块路径。保持 Task 1 绘制内部、样式、原始生成逻辑和数据协议的锁定边界。外围页面变更应通过图表回归验证。跨模块发现写入进度和决策记录。

按总控规范逐模块更新验收证据并提交。模块 00–09 禁止上线生产，生产数据库写入、正式支付操作和统一发布按总控规范执行。
