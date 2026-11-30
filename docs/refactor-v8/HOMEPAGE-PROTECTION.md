# Module 10C V5 · 官网保护基线

用户确认采用 ZIP 修订稿，并指定 V4 工作树尚未提交的新版首页为基线。V5 在独立分支复制对应首页源码。源工作树及其未提交改动由原持有者继续管理。

- 源工作树为 `IELTS-V8-10C-V4`，HEAD 为 `c2d92a7ca64dd21d744db12b8b084ebe2c643193`。11 个首页文件从工作树按字节复制并核对 SHA-256。Next.js 自动生成的开发类型入口独立于首页快照。 [源码清单](evidence/module10c-v5-homepage-source.json)
- V4 隔离 Preview 对应 `bbcfab188f5ab5c6c9bf0c1dd1e8d291ee20d6b6`。附件 20 张原始 PNG 均与索引 SHA-256 一致，截图 01–03 用于记录旧版问题。04–07 对应练习、草稿与真题，08–12 对应学习规划、专项、错题与分析，13–17 对应支持与会员，18–20 对应写作确认及批改等待。
- 首页直接依赖 `lib/brand.ts`、`lib/website-demo.ts`、品牌素材、`BrandLogo`、`PageFrame` 与 `UserSessionProvider`。演示报告还经 `ScoreSummary`、`EvaluationLayout`、`TabList`、`AnnotatedEssay` 和 `AnnotationDialog` 触达共用样式、弹窗与锚定浮层。根布局、AppShell、全局令牌、依赖锁文件和发现入口会影响首页运行。工作台改造使用组件或路由作用域，阶段验收检查共用依赖的运行效果。
- 本地回环验证用 Chromium 桌面和 WebKit 手机视口分别记录深浅主题的首屏和总评，覆盖邀请入口、主题偏好跨刷新、报告、波浪线批注、专项入口和规划项切换。演示期间浏览器 API 写请求为零。元数据和页面截图签名均有机器记录。 [运行基线](evidence/module10c-v5-homepage-browser.json)

## 工作台视觉取值

首屏实测浅色底为 #FAF9F5，主文字 #141413，分隔线 #E7E4DC。深色底为 #151515，主文字 #F3F0E9，分隔线 #2E2D28。按钮延用 10px 圆角、系统无衬线 UI 字体栈。分数与标题采用实测的 Iowan Old Style／Palatino／Georgia 衬线回退栈。工作台以 36px 工具栏、40px 表单和 44px 触屏操作区应用这些视觉取值。

## 每阶段核验

在隔离工作树运行：

```sh
MODULE10C_V5_STAGE=0 MODULE10C_V4_DEV=1 node tests/audit/browser-baseline.mjs /tmp/ielts-v5-homepage
```

后续阶段使用 `MODULE10C_V5_HOMEPAGE_BASELINE` 传入同浏览器版本生成的快照目录，验证八张 PNG 逐字节一致，并复查 SEO 与交互。视觉差异需要人工确认。首页业务、视觉和部署仍以用户确认版本为准。
