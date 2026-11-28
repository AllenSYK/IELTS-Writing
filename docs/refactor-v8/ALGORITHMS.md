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

## 2026-11-28 · 模块 01 恢复参数

浏览器重新可见或获焦时，隐藏或失焦达到 60 秒才触发恢复。重新联网、来自往返缓存的 `pageshow` 也可触发。连续事件在 1 秒内合并，会话查证同时间仅保留一次在途请求。SWR 全局关闭恢复再验证，由真题、学习规划及已显式声明的低频页面选择。普通客户端请求默认 30 秒，真题 15 秒，学习规划主入口 12 秒，当前生成任务状态 3 秒，认证的浏览端查询窗口 8 秒。超时覆盖应用 API 的 JSON 响应体。恢复只发起查证和已选读取，现有计时、评分、学习计划分配、权益及支付计算继续沿用原规则。 [恢复](../../lib/browser-recovery.ts) [传输](../../lib/api/transport.ts) [会话](../../components/auth/UserSessionProvider.tsx)

## 2026-11-28 · 模块 02 AI Gateway 与人民币成本

每次尝试在发出请求前取得 PostgreSQL 调用记录，记录任务、已认证账号、业务幂等键、尝试编号、模型及版本。预留公式为 `(输入预估 × 输入价 + 输出上限 × 输出价) × 0.000001`。预估使用文本 UTF-8 字节数、每条消息 32 个单位及每幅图片 16,384 个单位。多模态没有通用 tokenizer，预估只用于本模块的输入上限和影子预留。

实际输入与输出使用供应商返回的整数 Token 数，乘以该调用价格版本的每百万 Token 人民币价格及 `0.000001`，在数据库中用 `NUMERIC` 运算。已计入输入输出的缓存、图片和推理 Token 明细保留在原始用量中。供应商另计的附加费用在对账后计入。配置计量总额与供应商账单金额各自保存。缺失用量、价格或未核实附加费用保留待对账标记。超过 15 分钟进入异常视图。

模型规定的 Max Output 和用例要求取较小值。各会员档共用业务模型和输出上限。托管模型每个逻辑步骤最多配置 0–3 次重试，临时失败的间隔从 200 毫秒开始翻倍。Task 1 保留原有 Prompt、结构校验和模板回退，已发布模型的重试上限也适用。旧学习计划的日期与任务分配采用既有确定性规则。能力证据仅接受可定位到作文原文的引文。 [网关](../../lib/ai-provider.ts) [账本迁移](../../supabase/migrations/20261128093718_ai_gateway_usage_ledger.sql)

## 2026-11-28 · 模块 03 会员 AI 额度

Q_safe=P−F−B−R−T−P×M，0<Q≤Q_safe。扫码预算为 Q×(1+b)，默认 b=0.05，并独立验证扫码手续费及贡献利润。用订单有效期的 UTC 秒数除以 86,400 得到 D。滚动上限为 min(Q,k×Q/D)，默认系数是 0.75、1.5、8.4。邀约每方预付 Q_base×7/D。

短期采用 (t−w,t]，周期按获准开始时间归属。已知实结成本求和一次，活动剩余预留与待对账未结部分并入使用量。首个供应商调用前，在账号锁内核对短期限额、周期余额、权限和单操作约束。实际超预留时照实记账并阻止本期后续请求。由逐笔成本滑出窗口计算恢复时间。 [额度迁移](../../supabase/migrations/20261128101137_ai_member_quota.sql) [阶段上限](../../lib/ai-quota-plans.ts)

## 2026-11-28 · 模块 04 出题和题库

- 服务端为每个随机维度在非随机的合法选项中均匀抽取，使用 `crypto.randomInt`。Task 1 先抽主图型，再按该图型有效集合抽子类。Task 2 分别抽作答类型和主题。显式选择传入既有生成器。 [选择算法](../../lib/prompt-request-selection.ts)
- 导入为标准化正文生成 SHA-256 文本指纹。Academic Task 1 的精确指纹同时包含来源图形数据。结构向量记录题型、年份、分类、系列、主题、子问题数和步骤等字段。可选文本相似用 Jaccard 系数，交集至少 8 个词且相似度达到 0.8，人工查看最相关的 10 个候选。 [指纹](../../lib/question-bank/fingerprints.ts)
- 百分比饼图容差由各数值显示精度的半单位累加，上限 5 个百分点。非百分比饼图用原始单位校验，外围适配器为现有百分比绘制计算份额，并显示原始单位及数值。增长率按 `(现期 − 基期) / 基期` 校验，百分比乘 100，允许误差为显示精度的半单位。异常原始数值保留供审核。 [视觉校验](../../lib/question-bank/visuals.ts)
- 真题随机顺序由 `MD5(题目 ID + ":" + 种子)` 和 ID 决定。考试场次、日期、地点和方式条件必须命中同一出现记录。完整日期及场次等信息一致的报道聚到同一次出现，分享日期和来源作为独立证据保存。 [浏览与批次事务](../../supabase/migrations/20261128151527_writing_question_intake.sql)

## 2026-11-28 · 模块 05 写作评分

- 单篇四项等权。 `T1_raw = (TA + CC1 + LR1 + GRA1) / 4`，`T2_raw = (TR + CC2 + LR2 + GRA2) / 4`。两篇有效才求 `W_raw = (T1_raw + 2 × T2_raw) / 3`。对应八维权重前四项各 1/12、后四项各 1/6。
- 最终显示采用 `clamp(floor(2 × raw + 0.5) / 2, 0, 9)`。平台模拟分档与原始均分分开保存。旧版报告较早格式缺分项时，仅在重算组合结果时允许读取旧的保存分档。
- Prompt 版本为 `strict-rubric-v6`，算法版本为 `ielts-writing-raw-v1`。模型返回四项整数分，整体意见和提分建议使用中文。原文引用严格匹配，标注偏移按 UTF-16 定位。空白、乱码和无有效写作内容拒绝评分，局部批注失败保留已校验结果。官方评分标准及 Task 2 权重见 [评分资源](https://ielts.org/take-a-test/preparation-resources/writing-test-resources) 和 [考试格式](https://ielts.org/take-a-test/test-types/ielts-academic-test/ielts-academic-format-writing)。
