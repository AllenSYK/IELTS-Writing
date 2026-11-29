# 10C V2 · 旧 UI 来源审计

以隔离 V8 Preview 的 a4e7f0157a39303933bf3155e38ba9694f6283ab 为基线。递归检查 app、components 的 JSX、CSS、CSS Modules、内联样式、公共组件、主题、状态和后台。Playwright 记录实际匹配的规则和生成样式表，在浏览器中复查级联。

| 来源 | 实际影响 | 处置 |
| --- | --- | --- |
| globals.css 的焦点、旧按钮和编辑器焦点 | 官网只读文本蓝色描边，关闭按钮双描边，保存按钮蓝灰阴影 | 修改旧规则来源。输入、键盘按钮、Tab 和程序化导航采用对应反馈。 |
| globals.css 及 web-audit-refactor.css 的旧弹窗和报告 | Grid 空行、过大的评分块、批注锚定后仍显示全屏遮罩 | 自适应 Dialog、横向评分行、桌面 Popover 和手机详情。 |
| app-ui、ui-glass 与 Material 字形规则 | 真题、练习、报告、历史、错题、后台和法律页均有直接引用 | 迁至共享 Panel 和 SVG Icon，删除玻璃类和 Material 字体加载。 |
| pricing.css、PricingMotion、旧会员 CSS | 蓝紫背景、亮色光晕、独立旧试用及营销卡 | 三档购买、后台价格、可用付款方式和历史账单共享订单布局。删除无调用方的旧购买、试用视图；历史权益与 API 继续存在。 |
| SidebarQuota | 额外导航项和圆环 | 同行三条线，读本人真实额度接口。 |
| admin.css、认证、错误和等待状态 | 背景渐变、彩色图标底、手写移动导航与加载卡 | 源样式改用主题，复用 Drawer、Button、Input、Select、Badge、Skeleton。 |

Task 1 绘制、原始作图生成及协议不在变更集合内。保留图表依赖的旧主题变量值、图表边界及底色。打印、历史报告布局和原草稿的兼容选择器继续适用。仍保留若干局部布局、状态及语义颜色，逐页证据以实际渲染为准。
