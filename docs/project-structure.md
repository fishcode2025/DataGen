# Electron 项目结构

## 目录

- electron/main: Electron 主进程入口、窗口生命周期、IPC 注册。
- electron/preload: 向渲染层暴露受控 API，不直接暴露 Node 能力。
- src/app: 应用壳层、主题配置和路由入口。
- src/features: 按业务领域拆分页面、组件和本地数据。
- src/styles: 全局样式与品牌化主题补充。
- src/types: 渲染层共享类型声明。

## 当前约束

1. 渲染层不能直接访问数据库和文件系统。
2. 所有桌面能力都先经过 preload，再由主进程处理。
3. Ant Design 只作为控件底座，视觉风格由主题和全局样式二次定制。
4. 先把工作台壳层做稳，再继续接入项目管理、来源档案、主表、明细表和装配计划模块。
