# 空与梦 IELTS Writing 后端算法验收

本轮按用户 44 节后端指令执行，以仓库 [总控规范](../refactor-v8/MASTER-SPEC.md)、[算法规范](../refactor-v8/ALGORITHMS.md)、[数据协议](../refactor-v8/DATA-CONTRACTS.md)、模块 02–08 和 Antigravity 的 [接管审计](../refactor-v8/ANTIGRAVITY_TAKEOVER_AUDIT.md) 为原始依据。目标求解成本与题目级难度聚合取已有版本所登记的方案。题目特征置信度是新增的来源元数据，暂未用于概率或推荐系数。

开发基线为 V5 接管提交 `ae15dcec19fc6c0f050219acf289555121f4d3c9` 的发布后续提交 `c409dcf7d676e70745cf07689f00c0d0f2945c7b`。旧重构目录位于 `73bdeb22c63cc395bee2bd904fc2c29cfc92ddda`，其中已有 151 个已跟踪的改动。V5 接管工作树另有生成文件改动。两处工作树均保留。独立工作树使用 `codex/ielts-backend-algorithms`。

Vercel 隔离项目的最新已就绪记录为 `dpl_6PrX3WwF8JNAj5tWy8CRfPpK5aTp`。Vercel 记录来自 CLI，未提供可核验的 Git 元数据。[最新隔离预览](https://ielts-writing-v8-staging-ekcdu4a9c-allensyks-projects.vercel.app) 托管 Supabase 只读查询发现隔离库登记 21 条迁移，旧生产库登记 45 条。本轮新迁移均使用回环 PostgreSQL 验收。托管历史的压缩批次与本地文件数量各有独立口径。

[需求追踪矩阵](ALGORITHM-TRACEABILITY.md) 给出 02–08 的公式、接口、数据库、验收与开放项。[机器证据](verification.json) 记录本地基线与实测结果。

## 业务链路

- 评分入口保留 Rubric、证据定位、模型与 Prompt 版本。新的评分须由可信回执确认。写作保存后同步题目完成，失败可按待办重试。数据库原有评估触发器更新技能、复习及规划事件。
- 专项首次作答安置在已有 `drill_attempts` 约束内。掌握估计、目标差距和复习共同生成动态计划。学习分析、TXT 与 PDF 共用服务端统计。
- 自动出题先检查共享库存，使用数据库占用和生成租约。已审定的近重复关系沿确认链传播，题型标签差异的 Task 2 可按完整题干排除。
- AI 成本继续走统一网关。PFBRM 快照共享一次账本查询，周期硬上限、已合法开始的操作和待核对成本沿用版本化规则。扫码与邀请以隔离支付事实及 SQL 脚本核对。

## 验收范围

工作树保留首页、页面和视觉资源。Task 1 原始生成、渲染和数据协议沿用 V5。生产部署、生产数据写入、真实收费和付费 AI 调用在本轮证据中均为 0。真实评分校准、真实推荐效果和托管候选联调另见 [校准计划](ALGORITHM-CALIBRATION-PLAN.md) 和 [数据库审计](DATABASE-SECURITY-AUDIT.md)。
