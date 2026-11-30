# 动态调度与学习日期

`adaptive-writing-v3` 以北京时间规划未来 14 个自然日。日期按每周学习日和考试日前的范围，服务端 UTC 时间戳独立保存。每天扣除预留任务分钟，优先处理到期复习，再覆盖写作与模考及新增技能探索。20/40/60 分钟项目按完整练习计入预算。继续中的任务、既有草稿和历史记录由数据库计划事务保留。

重复题通过来源 ID、canonical ID、文本键和已领取题目约束。证据、批改、练习和计划变更推进修订，commit 时比较任务、设置与输入版本，并保留锁定任务。旧界面调用的历史任务 API 继续读取已有指派，缺题自动补选也读取永久排除。

统计使用北京时间最近 14 日和前 14 日，按 Task、评分模型、Prompt 和训练类型分别比较。两侧每个 Task 至少两篇。TXT 和 PDF 的汇总数据来自 `adaptiveOverview`。会员滚动使用真实经过时间。

[服务端入口](../../app/api/study-plan/adaptive/route.ts) [计划测试](../../tests/module07-adaptive.test.ts) [数据库测试](../../supabase/tests/adaptive_learning_v2.sql)
