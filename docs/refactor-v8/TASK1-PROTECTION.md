# 模块 00 · Task 1 保护边界

现有 Task 1 图表的内部样式、绘制、原始生成逻辑及输入协议锁定。外围改造保留同样的渲染和历史兼容。将外部题库转换为现有输入，图表本身继续消费已有协议。 [总控规范](MASTER-SPEC.md)

| 边界 | 文件 |
| --- | --- |
| 渲染组件 | `components/task1/` 全目录，含 `Task1Visual`、图例、Line、Bar、Pie、Table、Mixed、Process、Map 和 `map/` 动态及历史绘制 |
| 数据类型与校验 | `lib/ielts-questions.ts`、`lib/task1-chart-schema.ts`、`lib/process-schema-v2.ts`、`lib/validators/mapSchema.ts`、`lib/writing-session.ts` 中 Task 1 snapshot 和恢复逻辑 |
| 原始生成与输入适配 | `lib/task1-fallback-questions.ts`、`lib/writing-options.ts`、`lib/writing-prompt-generation.ts`、`lib/writing-question-generation.ts`、`lib/ai-writing-question-bank.ts`、`lib/past-paper-{practice,readiness}.ts`、`lib/uploaded-writing-task{,-ai}.ts` 中 Task 1 逻辑 |
| 图表资产与样式 | `public/ielts/task1-*.svg`。全局样式中图表选择器及其祖先容器规则，图表依赖的主题变量、继承色、字体、尺寸、滚动与打印样式 |
| 兼容边界 | `scripts/check-no-legacy-map.mjs`、`supabase/migrations/20260630120000_clean_map_v1_data.sql`；编辑器和报告的 `Task1Visual` 输入，出题、上传、草稿和记录 API 的图表校验 |
| 可改外围 | `app/write/[mode]/page.tsx`、`app/result/page.tsx` 和应用外壳的非图表部分。回归同时核对真实写作区、报告和历史恢复。 |

[Git blob 清单](evidence/task1-git-baseline.json) 给出 34 个保护或共享源文件的起点提交 blob 与当前工作树 blob。文件还记录共享 CSS/编辑器/报告等 10 个上下文文件及 129 条图表规则指纹。共享文件的图表相关部分属于锁定边界。提交前执行 `git hash-object -- <path>` 对照工作树指纹，并审查共享文件的 diff。新影响图表的 CSS 规则、全局设计变量和依赖仍需通过截图和样式核对。

工作树已有 `PieChartQuestion.tsx`、`map/MapElements.tsx`、`task1-chart-schema.ts` 等图表相关差异。截图和哈希以开工工作树为准，HEAD 哈希另列。模块 00 提交仅含审计和验证材料。

## 固定样本与视觉证据

- 固定 15 个 `WritingQuestion` 输入来自仓库样例，覆盖折线、柱状、饼图、表格、三种组合、三种流程、地图及平面图/前后对比、动态与静态对比映射。平面图和前后对比样本与地图复用几何，以验证各入口映射。General Training 信件由原有 E2E 验证。
- 在 Next production build 的真实 `/write/task1` 页面，通过规划指定题 API 加载样本。仅 Supabase 接口使用本地固定响应。每例在 1440×900 和 390×844 首屏捕获 `.task1-visual`，检查实际表格/SVG、渲染器标识、溢出时可聚焦并能滚到最右侧。初始移动端截图中右侧渐隐是滚动容器的既有表现。
- 检查 [截图目录](evidence/task1/) 和 [逐图 SHA-256 及尺寸](evidence/browser.json)。逐字节比较要求同一操作系统、系统字体、Playwright Chromium 和像素比例。跨平台先检查结构和视觉差异，再判定是否为回归。当前截图运行未覆盖其他浏览器、所有地图几何组合、报告里的全部图型或付费生成质量。报告与图表适配由现有测试和后续报告模块补全。
- 原始 `line_graph` 别名、真实 AI 子类降级差异记入问题 R06。样本以正常编辑器入口接受的题目协议为准。 [问题清单](ISSUES.md)

复跑命令见 [测试矩阵](TEST-MATRIX.md#复跑浏览器基线)。出现差异时回看外围布局、图表容器条件及变量依赖，保护项改动走总控确认。

## 模块 10B Git 候选

干净 Git 构建捕获 15 个固定输入的 30 张图，验证图形、表格及有溢出时的键盘和滚动。24 张逐字节与模块 00 工作树基线一致，另 6 张对应同一地图数据从地图、平面图及前后对比入口的桌面、移动视口。尺寸、渲染器及结构指标相同，停车场长标签与地图布局涉及历史差异，需待批准并核对具体图形。较早一次观察到组合图截图不同，同条件干净复跑未重现，动画稳定性仍应看过程截图。

旧地图保护组件、图表 schema、原始生成与 fallback 源码保持与 73bdeb2 一致。历史 schema 只允许已登记的旧读表达，strict 写校验和旧协议拒绝测试原样。已知 alias 与旧生成器双饼图错配用请求及题库外围处理。还需要真实模型细分出题、全降级、开工前既有图表差异及旧生产 PDF 权限核对。

### 用户批准的局部修复

用户批准纳入两处开工前已有修复。动态地图在图表容器的内联宽度达 42rem 时并排，否则纵向排列并旋转箭头。停车场长标签超过可用宽度时限制 SVG 文本宽度并保留文字。此批授权仅覆盖布局和停车场长标签。图元枚举、饼图、生成和数据协议使用原 Git 实现。最终候选须从干净构建重做 30 图对照。
