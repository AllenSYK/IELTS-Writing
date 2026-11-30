# 10C V2 · 视觉验收

部分验收，等待用户体验。以隔离 V8 Preview a4e7f0157a39303933bf3155e38ba9694f6283ab 为对照。回环测试使用合成账号和数据。

| 交付 | 内容 |
| --- | --- |
| 前后截图 | 逐路径矩阵记录桌面、手机、亮暗主题、最终路径、HTTP、横向溢出、控件样式和当时状态。 |
| 实际操作 | 退出与草稿保存失败、X、编辑器、Tab、评分、原文批注、三档会员、额度、切换月份、真题 Select 和认证输入。 |
| 录屏 | Chrome、WebKit 与 iPhone 13 WebKit 关键交互的原始视频。 |
| Task 1 | 15 个真实绘制路径的固定输入，桌面和手机独立截图、DOM 与滚动范围，按 SHA-256 比对。 |

复跑在无实际环境文件的生产构建中执行。构建期 Supabase 公共 URL 使用 http://127.0.0.1:47330。运行 MODULE10C_VISUAL=1 MODULE10C_ASSERT=1 MODULE10C_ROUTES=1 node tests/audit/browser-baseline.mjs <证据目录>。旧版本取证时不启用新版本断言。

逐页截图覆盖初始及实际渲染状态。托管真实数据的所有条件分支、原生 Safari、物理设备，以及 Claude 登录后网页与同版本 APP 的对照待补。用户明确验收前，全站 UI 重构保持部分验收。

## 回归与托管记录

独立构建已记录 347 项单元测试、类型检查、ESLint 0 错误与 21 条已有警告、学习和错题流程、七段端到端套件，以及 30 张 Task 1 截图逐字节一致。隔离托管首页和定价返回 200，Chrome 与 WebKit 打开总体评价及批注。候选 SHA、实际部署元数据以及原始设备证据见本地交付目录的验收索引。

## Module 10C V5-A · 代表性页面待人工确认

Chromium 1440×900 与 iPhone 13 视口 WebKit 各验证深浅主题。高级筛选、真实空态、点击确认和键盘确认生成 16 张样例截图。数字、交互与截图摘要见 [阶段 A 浏览器记录](evidence/module10c-v5-a-browser.json)。

- 真题默认工具栏 36px，触屏 44px。桌面同排控件中心偏差为 0px。日期组等高，初始值为空，两个有效日期作为独立原字段请求服务端。桌面 AppHeader 到业务内容 24px，手机 20px。
- 搜索提交、日期区间、清除筛选和 Task 条件切换都连接原真题接口。额外检查 1920、1280、1024、768、390 和 320px 下展开筛选的横向范围。
- 练习确认点按时取消按钮聚焦，外描边及阴影为空。键盘打开时有 2px 焦点，Esc 恢复触发点。本地组件预览实测表单控件 40px，粗指针 44px。
- 以冻结版本同浏览器比对首屏及总评共八张 PNG，像素一致，SEO 和实测颜色字体一致。手机基线在演示完成布局、品牌图解码后定位至页面顶部。总评采用弹窗本体截图，以验证弹窗而不受粘性页眉背景绘制时间影响。 [首页保护](HOMEPAGE-PROTECTION.md)

生产模式同样运行四种桌面、手机及主题组合。焦点回退已验证不会覆盖关闭弹窗后紧接的键盘操作。


## 2026-11-30 · Antigravity 全站接管视觉与交互验收

基于生产构建（`next build --webpack` + `next start`，137 条路由）运行完整 Chromium + Playwright WebKit 自动化视觉与交互验收，共捕获 27 张全站截图 + 1 段 `AssessmentReveal` 完整交互录屏，且全部关键截图均经逐张人工目视复核：

- **官网首页零退化验证**：
  - 11 个冻结首页源文件 SHA-256 与 `docs/refactor-v8/evidence/module10c-v5-homepage-source.json` `11/11` 逐字节一致；
  - 亮/暗计算样式 100% 匹配基线；8 张首页视觉基线 PNG 中 5/8 逐字节一致，3/8 桌面图仅存在 45–75 像素（<0.036%）亚像素抗锯齿差异，肉眼完全一致。
- **Task 1 30 张图表回归**：
  - 34 个受保护 Task 1 源文件改动数为 `0`；执行 `node tests/audit/browser-baseline.mjs` 全部 15 样本 30 张桌面/移动 PNG 与基线一致，12 条审计路由 0 错误。
- **全站工具栏与控件精度实测（boundingClientRect）**：
  - `/ielts/past-papers`：5 个同排控件实测 `[36, 36, 36, 36, 36]`，`maxHeightDelta = 0px`，`maxCenterDelta = 0px`；
  - `/history`：6 个同排控件实测 `[36, 36, 36, 36, 36, 36]`，`maxHeightDelta = 0px`，`maxCenterDelta = 0px`；
  - `/analytics`：2 个同排控件实测 `[36, 36]`，`maxHeightDelta = 0px`，`maxCenterDelta = 0px`。
- **关键缺陷逐项视觉清零**：
  - WebKit（Safari 引擎）`/ielts/past-papers` 展开筛选后起始/截止日期框真正为空（无当天日期）；
  - 10 条工作区路由严格仅 1 个 `<h1>`（无重复标题）；
  - 正式写作编辑区聚焦无变色、无棕色内线、顶栏无 `.ds-badge`、无降级横幅；
  - `AssessmentReveal` 处理态封印卡片与揭晓态 Band 7.0 + 四维卡片已目视核验并录制 `.webm`；
  - `/study-plan` 严格 3 项 KPI、无 `学习分析` 按钮、选中日期柔和无硬框；
  - `/analytics` 极简趋势总览 + 真实下载 PDF（Quick Look 栅格化中文清晰无溢出）与 TXT；
  - `/result` 四维分数在 1440px 单行 4 列对称排布；
  - `/support`、`/billing`、`/login`、`/pricing`、`/admin/question-pool` 亮/暗模式色彩与层次完全同步官网；
  - 390px 与 320px 移动视口跨 6 条核心工作区路由横向溢出全部 `<= 2px`，`pageErrors = 0`。
- **待人工在真机与托管 Preview 复核项**：macOS/iOS 原生 Safari App、物理触屏设备与真实托管账号数据下的体验确认。
