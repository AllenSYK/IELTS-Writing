# 模块 04 · 写作工作台与题库

## 写作入口

- `/practice` 提供 AI 出题同屏配置。完整模考同时显示 Task 1 和 Task 2 的选项，切换模式时保留同一账号在本标签页的配置。Task 1 图型切换只清除失效子类。模式、图型、子类、议论文类型及主题来自现有枚举。
- `POST /api/ai/generate-prompt` 对随机维度独立抽取合法项。模考继续使用模块 03 的合并请求及额度操作。当前工作树已有的 AI 缓存题库消费同一具体配置。Git 基线的直连生成器也消费同一具体配置。
- `/practice/upload` 支持 PNG、JPEG、WebP、UTF-8 TXT 及粘贴文本。图片进入既有 OCR 和隐私授权校验。Task 2 及 General Training 的文本在服务端校验。Academic Task 1 由含图表的图片提供视觉材料。预览可编辑识别出的文字、对照原图和查看可渲染的图表。用户确认后直接进入个人编辑器。
- 用户勾选授权时，确认事务保存独立的投稿候选及授权时间。审核员可以查看授权原件和识别结果、填入版权证据、生成正式批次预览或拒绝。候选的审核状态与个人题目独立。编辑器先恢复草稿内的题目快照，再读取上传题目。读取失败时显示重试，避免把原作文接到另一道题上。

## 真题浏览

`/ielts/past-papers` 保持一级导航。列表保留任务、频率、来源、图型、Task 2 题型、主题、搜索、年份、场次、考试方式、完整度和日期区间，并新增考试地区。收录、考试、分享日期分开显示。来源类型保留回忆、出版、投稿和官方材料的原始分类。发布可见条件和所有筛选由同一 SQL 查询处理，种子排序覆盖完整匹配集合。

历史题库暂停主动搜集与修正。模块 00 的只读异常记录保留，包括 3 道缺图的隐藏题及 91 条需要核查精度的 1 月 1 日记录。 [数据库基线](DATABASE-BASELINE.md) [问题清单](ISSUES.md)

## 后台操作

在 `/admin/past-papers/intake` 选择 JSON、CSV 或 XLSX。每次预览接受最多 500 条、2 MiB 的资料。XLSX 读取首张工作表。CSV 与 Excel 的数组或对象字段使用 JSON 单元格。新适配器在服务器用 `registerQuestionAdapter` 注册，提供 `parse`、`normalize`、`validate`、`deduplicate` 和 `mapToCanonicalQuestion` 五个方法。

最小 Task 2 导入示例（演示数据）

```json
[
  {
    "taskType": "task2",
    "title": "Public transport",
    "questionText": "Many cities invest in public transport. To what extent do you agree with this policy?",
    "task2QuestionType": "agree_disagree",
    "topics": ["transport"],
    "examDate": "2025-03-01",
    "sourceDate": "2025-03-07",
    "sourceType": "exam_recall",
    "sourceUrl": "https://example.invalid/recall",
    "rights": "license",
    "rightsEvidence": "填写可核验的授权证明"
  }
]
```

题干类型可用 `task1_academic`、`task1_general` 或 `task2`。Academic 的 `task1VisualTypes` 标出主图型，`task1VisualData` 填写 `format: "question-bank-v1"` 及一组原始 `chart`、`map` 或 `process`。图形对象沿用既有渲染数据形状。饼图通过 `pieUnits.main` 或组合图子项位置指定原始单位。增长率在 `growthRates` 声明零起始的行、基期列、现期列、结果列、比例类型与显示精度。组合图按零起始的 `chartIndex` 指向对应子图。地图导入每个阶段须有唯一面板编号，每个阶段内元素编号须唯一。

预览逐行展示正文、视觉资料、来源、日期、失败原因及重复候选。管理员每次最多批准 100 条。精确重复关联既有题目。结构或文本相近的候选经人工判断。完整题干和出处由审核员核对，公开可访问的链接仍需有效的收录授权证据。只有考试年份时保留年份，日期为空。

回滚会撤回该批贡献的出现证据。仍被有效批次使用的题目继续可见。其余由本流程新增的题目可恢复归档，恢复沿用原题目 ID。题干、主类型和图表数据作为已收录版本保留。更正真实资料时使用有来源依据的新版本及归档流程。

## 代码与迁移入口

| 范围 | 文件 |
| --- | --- |
| 练习配置及随机发题 | [选择控件](../../components/practice/WritingModeSelector.tsx)、[出题 API](../../app/api/ai/generate-prompt/route.ts)、[随机实现](../../lib/prompt-request-selection.ts) |
| 私有题目 | [上传页面](../../app/practice/upload/page.tsx)、[预览控件](../../components/practice/UploadedTaskPanel.tsx)、[识别 API](../../app/api/ai/parse-uploaded-writing-task/route.ts)、[确认处理](../../app/api/user/uploaded-writing-tasks/%5Bid%5D/confirm.ts) |
| 题库浏览和收录 | [真题列表](../../app/ielts/past-papers/page.tsx)、[查询 API](../../app/api/past-papers/route.ts)、[审核页面](../../app/admin/past-papers/intake/page.tsx)、[录入 API](../../app/api/admin/past-papers/intake/route.ts) |
| 参数、校验和事务 | [适配器](../../lib/question-bank/import.ts)、[视觉校验](../../lib/question-bank/visuals.ts)、[指纹](../../lib/question-bank/fingerprints.ts)、[迁移](../../supabase/migrations/20261128151527_writing_question_intake.sql) |

## 验收

复跑与机器证据见 [测试矩阵](TEST-MATRIX.md) 和 [模块证据](evidence/module04-verification.json)。真实 OCR 服务、完整 Supabase Auth/Storage 环境及用户未来提供的外部题库待隔离联调。模块状态为部分验收。生产部署、数据库写入及正式付费操作均未发生。
