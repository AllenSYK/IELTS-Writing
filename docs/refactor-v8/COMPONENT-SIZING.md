# 10C V2 · 公共组件尺寸

| 组件 | 尺寸和交互 |
| --- | --- |
| Button、IconButton | 标准 36 px，表格精简操作 32 px，粗指针操作 44 px。功能图标 16 或 18 px。 |
| Input、Select、Textarea | 单行 36 px，粗指针 44 px。输入焦点用单边框，写作编辑器用暖色表面和输入侧标记。Textarea 无拖拽柄。 |
| Radio、Checkbox、Switch | 原生表单语义、禁用和键盘操作。会员档位通过暖灰表面和统一勾选图标体现选中。 |
| Badge、Tabs、ListRow | Badge 24 px，字号 12 px。Tab 使用标准控件行高，键盘状态加下划线。ListRow 由内容决定行高。 |
| Dialog、Drawer | 确认 420 px，普通 560 px，表单 640 px，详情 704 px。屏幕较窄时内容适配可用宽度。全屏和导航抽屉有独立尺寸。 |
| Popover、Tooltip | 浮层圆角 12 px。批注和额度通过 CSS 锚点翻转，兼容浏览器使用坐标、内容高度和滚动位置定位。 |
| UsageIndicator、Progress、Skeleton、Calendar | 额度 SVG 20 px，粗指针点击区 44 px。进度取业务状态，骨架保留布局，日历保留七列和任务区域。 |

间距 4、8、12、16、20、24、32、40、48 px。导航 38 px、图标 18 px、图文间距 10 px。按压、状态、浮层和布局动效 100、160、200、260 ms，减少动态效果时使用 0 ms。

参数通过 IELTS 的 1440 px 桌面与 390 px 触屏视口检查。Chrome 自动化请求遇到浏览器挑战。在原生 Safari 已查看 Claude 登录页，并观察已登录新聊天页的导航与选择控件。完整的同版本 APP 和实机并排校准待人工验收。
