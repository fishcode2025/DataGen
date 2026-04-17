#!/bin/bash

# 跨平台打包脚本
# 用法: ./scripts/pack.sh [mac|win|linux|all]

set -e

PLATFORM=${1:-all}

echo "=========================================="
echo "  DataGen 跨平台打包脚本"
echo "=========================================="
echo ""

# 检查 pnpm
if ! command -v pnpm &> /dev/null; then
    echo "❌ 错误: pnpm 未安装"
    exit 1
fi

# 使用 npm 安装依赖以避免 pnpm 符号链接问题
echo "📦 安装依赖（使用 npm 以避免 electron-builder 兼容性问题）..."
npm install

# 运行测试
echo ""
echo "🧪 运行测试..."
pnpm test || {
    echo "⚠️  测试失败，是否继续打包？(y/n)"
    read -r response
    if [[ "$response" != "y" ]]; then
        echo "❌ 打包已取消"
        exit 1
    fi
}

# 类型检查
echo ""
echo "🔍 类型检查..."
pnpm typecheck || {
    echo "⚠️  类型检查失败，是否继续打包？(y/n)"
    read -r response
    if [[ "$response" != "y" ]]; then
        echo "❌ 打包已取消"
        exit 1
    fi
}

# 根据平台打包
case $PLATFORM in
    mac)
        echo ""
        echo "🍎 开始打包 macOS..."
        pnpm pack:mac
        ;;
    win)
        echo ""
        echo "🪟 开始打包 Windows..."
        pnpm pack:win
        ;;
    linux)
        echo ""
        echo "🐧 开始打包 Linux..."
        echo "ℹ️  注意: 仅打包 AppImage 格式（deb 在 macOS 上有兼容性问题）"
        pnpm pack:linux
        ;;
    all)
        echo ""
        echo "🌍 开始打包所有平台..."
        echo "ℹ️  Linux 仅打包 AppImage 格式"
        pnpm pack:mac
        pnpm pack:win
        pnpm pack:linux
        ;;
    *)
        echo "❌ 未知平台: $PLATFORM"
        echo "用法: $0 [mac|win|linux|all]"
        exit 1
        ;;
esac

echo ""
echo "=========================================="
echo "✅ 打包完成！"
echo "📁 输出目录: dist/"
ls -lh dist/
echo "=========================================="
