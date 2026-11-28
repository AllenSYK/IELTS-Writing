# 模块 00 · 设计系统现状

当前视觉来源是仓库实际工作树。后续视觉和交互遵循总控指定的 Claude 网页与 APP 参考，保留雅思产品信息架构及 Task 1 锁定范围。 [总控规范](MASTER-SPEC.md) [Task 1 保护](TASK1-PROTECTION.md)

| 范围 | 当前来源 |
| --- | --- |
| 色彩、表面与角色 | `app/globals.css` 的 `--surface*`、`--on-surface*`、`--outline*`、焦点和品牌变量，配合主题类和响应式规则 |
| 字体和图标 | 本地 Inter、Material Symbols、Lucide；后台和公共内容另有局部字号、间距和排列规则 |
| 全局组件 | `app-ui` 的 GlassPanel、MaterialIcon 等，交互系统管理 toast、全局搜索和快捷键。AppShell 确定侧栏、头部、全屏和正文滚动 |
| 弹层 | `CenteredDialog` 使用原生 `showModal`、命名与 cancel，`useNativeModal` 对旧浏览器补处理 backdrop。移动侧栏和部分业务组件有独立策略 |
| 模块样式 | 官网 `home.module.css`、错题本 CSS Module、`app/styles/` 的全局覆盖、后台 `admin.css`、定价及会员样式 |
| 当前验收 | 官网检查 1440、768、390、320 宽度，覆盖关闭 JS、键盘跳过链接、主题、动画暂停。错题 E2E 覆盖 390 宽度。Task 1 有桌面/移动图像和滚动范围样本。 |

后续设计验收检查键盘焦点、对话框关闭和返回焦点、移动视口、主题及无障碍名称。浏览器结果与不同层的样式来源见 [架构](ARCHITECTURE.md) 和 [测试矩阵](TEST-MATRIX.md)。

## 模块 01 · 初版参数与使用入口

| 职责 | 实现 |
| --- | --- |
| 间距、圆角、字体、动效 | [design-tokens.css](../../app/styles/design-tokens.css)。间距 4、8、12、16、20、24、32、40、48px，圆角 8、10、12、16、20px。按压、悬停、弹层和滑动分别为 90、140、210、280ms。 |
| 明暗主题 | [theme.css](../../app/styles/theme.css)。浅色画布、表面、侧栏和选中为 `#FAF9F5`、`#FFFFFF`、`#F5F4EE`、`#E8E6DD`。文本为 `#141413`、`#52514E`，品牌强调为 `#C6613F`。深色画布和表面为 `#151515`、`#20201F`。实底按钮使用更深的 `#A44A2F` 配白字，键盘环采用暖棕色，强制颜色模式取系统高亮。 |
| 排版与图标 | 系统衬线和中文衬线回退用于 Overall、报告英文正文和价格。界面用 Inter、平台无衬线和中文字体回退。新增图标统一 Lucide。Task 1 图表及旧图表依赖的主题变量保留。 |
| 控件和状态 | [controls.tsx](../../components/ui/controls.tsx) 提供 Button、IconButton、SegmentedControl、Input、Textarea、Select、Checkbox、Switch、Skeleton、Progress、UsageRing、ListRow、EmptyState、ErrorState、Calendar。 [TabList](../../components/ui/TabList.tsx) 供报告使用。 |
| 弹层 | [overlays.tsx](../../components/ui/overlays.tsx) 提供 Dialog、Drawer、DropdownMenu、Popover 和 Tooltip。旧 CenteredDialog 出口复用 Dialog，确认框共享相同实现。 |
| 布局 | [workspace.css](../../app/styles/workspace.css) 管签到应用壳和管理端框架。原有业务 CSS 继续由所属页面维护。报告沿用原 Task 1 变量范围。 |
| 预览 | `/design-system` 在开发模式可用。隔离生产构建的验收启动使用 `IELTS_DESIGN_PREVIEW=1`。预览中的日期、额度和失败反馈是组件夹具。 |

视觉初版使用用户确认的暖色参数。Safari 访问 Claude 实际网页到达登录入口，当前设备缺少同版本已登录的网页和 Claude APP 对照。社区手册用于组件比例参考，Claude Academy 用于设计系统组织原则。当前参数待实际界面对照后一次性校准并锁定。 [社区索引](https://openclaudeui.com/en) [社区 1.x 手册](https://openclaudeui.com/en/docs/v1/01) [Claude Academy 教程](https://academy.claude.com/tutorials/create-a-design-system-with-claude)
