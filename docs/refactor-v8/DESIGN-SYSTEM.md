# IELTS Writing · Claude 设计系统

Claude APP 和网页为视觉参照。本系统使用同一套公共语义 token 和组件服务 IELTS 写作、学习和运营。

| 职责 | 实现 |
| --- | --- |
| 间距、控件、字体及动效 | [design-tokens.css](../../app/styles/design-tokens.css) 和 [公共组件尺寸](COMPONENT-SIZING.md)。界面用 Inter 和中文无衬线回退，Overall、价格和阅读标题使用衬线。 |
| 亮暗主题 | [theme.css](../../app/styles/theme.css)。浅色画布 #FAF9F5、表面 #FFFFFF、侧栏 #F5F4EE。深色画布 #151515、表面 #20201F。常态实底操作 #A44A2F。 |
| 控件和状态 | [controls.tsx](../../components/ui/controls.tsx)、[TabList](../../components/ui/TabList.tsx) 和 [公共样式](../../app/styles/design-components.css)。 |
| 弹层 | [overlays.tsx](../../components/ui/overlays.tsx) 管 Dialog、Drawer、DropdownMenu、Popover 和 Tooltip。批注和额度共用 [AnchoredPopover](../../components/ui/AnchoredPopover.tsx)。 |
| 焦点 | 标准按钮一个内侧描边，Tab 用下划线，输入用边界和光标，程序化导航不高亮整个页面。强制颜色模式使用系统颜色。 |
| 图标与绘图 | 交互图标用 Lucide。Task 1 的主题依赖和原绘制单独保护。 |
| 组件预览 | /design-system 在开发或明确隔离测试开关下可用，样例额度和状态为夹具。 |

参数与页面证据见 [视觉验收](UI-VISUAL-ACCEPTANCE.md)。

## 10C V4 · 页面布局

- `PageFrame` 支持表单、阅读、标准、宽工作区四种内容宽度，分别为 32、52、70、86rem。内容宽度含共享边距。
- `PageHeading` 负责页面标题、可选说明及操作。标题采用编辑字体，正文和控制装置采用界面字体。
- `ds-stack`、`ds-columns`、`ds-actions`、`ds-inset` 提供纵向节奏、自动折行列、操作区和容器内边距。组件和页面通过同一组语义变量读入尺寸。
- 交互沿用共享 Button、Input、Select、Checkbox、Radio、TabList、Dialog 和 Drawer。键盘焦点采用统一颜色、宽度和间距。标签页保留紧贴标签区域的轮廓。
- 页面可调整内容间的布局关系。Task 1 绘图、协议、生成逻辑、变量映射和裁切宽度按图表回归保护。

## 10C V5-A · 工作台代表控件

以用户确认的 Antigravity 首页作为视觉参考。工作台使用自有作用域，暖浅色画布 #FAF9F5，普通分隔线浅色 #E7E4DC、深色 #2E2D28。工具栏、主表单、粗指针触控最小块高为 36、40、44px。文本可放大并驱动控件增高。Select 保持 HTML 表单和键盘语义，由支持的浏览器启用可定制选择器，其他浏览器保留原生选单。

共享 `WorkspaceFrame`、`Toolbar`、`FormFields`、`SearchInput` 和 `DateRangePicker` 复用既有 Button、IconButton、Input、Select、Dialog、Popover、Tabs、SegmentedControl、ListRow 等公共控件。搜索表单中的文本框与下拉框各自保留自然 Tab 顺序。 [页面约定](PAGE-LAYOUT-CONTRACTS.md) [焦点审计](FOCUS-STATE-AUDIT.md)
