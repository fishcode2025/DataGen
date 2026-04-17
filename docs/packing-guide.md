# 跨平台打包指南

## 概述

本项目支持在 macOS 上交叉编译 Windows 和 Linux 安装包。

## 前提条件

- Node.js 20+
- pnpm 8+
- macOS / Linux / Windows 操作系统

## 打包命令

### 方式一：使用 npm scripts

```bash
# 打包 macOS（Universal: x64 + arm64）
pnpm pack:mac

# 打包 Windows (x64)
pnpm pack:win

# 打包 Linux (x64 AppImage)
pnpm pack:linux

# 打包所有平台
pnpm pack:all
```

### 方式二：使用打包脚本

```bash
# 打包所有平台
./scripts/pack.sh all

# 仅打包特定平台
./scripts/pack.sh mac
./scripts/pack.sh win
./scripts/pack.sh linux
```

## 输出文件

打包完成后，所有文件位于 `dist/` 目录：

| 平台 | 文件 | 说明 |
|------|------|------|
| macOS | `DataGen-0.1.0.dmg` | 磁盘镜像（通用二进制） |
| macOS | `DataGen-0.1.0.zip` | 压缩文件（通用二进制） |
| Windows | `DataGen Setup 0.1.0.exe` | NSIS 安装程序 |
| Linux | `DataGen-0.1.0.AppImage` | 独立可执行文件 |

## 平台特定说明

### macOS

- 生成 Universal 二进制（同时支持 Intel 和 Apple Silicon）
- 输出格式：DMG + ZIP
- 需要签名？配置 `mac.identity` 或使用代码签名证书

### Windows

- 在 macOS 上交叉编译，使用 Wine 兼容层
- 输出格式：NSIS 安装程序
- 支持自定义安装路径
- 自动创建桌面和开始菜单快捷方式

### Linux

- 在 macOS 上交叉编译
- 输出格式：AppImage（推荐）
- ⚠️ deb 包在 macOS 上有兼容性问题，默认不生成

## 自定义应用图标

将图标文件放到 `build/` 目录：

```
build/
├── icon.icns    # macOS (512x512 或更大)
├── icon.ico     # Windows (256x256 或更大)
└── icon.png     # Linux (512x512 或更大)
```

然后重新运行打包命令。

## 故障排除

### 测试失败

运行 `pnpm test` 查看测试状态。某些测试需要 Node.js 22+（SQLite 支持）。

### 类型错误

运行 `pnpm typecheck` 检查类型。

### 打包失败

1. 清理输出目录：`rm -rf out dist`
2. 重新安装依赖：`pnpm install`
3. 查看完整日志：添加 `--debug` 参数

## electron-builder 配置

完整配置见 `package.json` 的 `build` 字段，包括：

- appId 和产品信息
- 各平台目标和架构
- NSIS 安装程序选项
- 文件包含规则

## 版本管理

版本号从 `package.json` 的 `version` 字段读取。更新版本：

```bash
npm version patch  # 0.1.0 -> 0.1.1
npm version minor  # 0.1.0 -> 0.2.0
npm version major  # 0.1.0 -> 1.0.0
```
