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
