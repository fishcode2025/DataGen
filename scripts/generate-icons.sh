#!/bin/bash

# 图标生成脚本（可选）
# 用于生成各平台的默认图标

set -e

BUILD_DIR="build"

echo "🎨 生成应用图标..."

# 检查是否有 ImageMagick 或其他图标工具
if command -v convert &> /dev/null; then
    # 创建简单的占位符图标（蓝色正方形）
    convert -size 1024x1024 xc:#4A90D9 "$BUILD_DIR/icon.png"
    
    # 生成 macOS icns（需要图标包工具）
    # 这里只是提示用户如果有真实图标可以替换
    echo "✅ 已生成 PNG 图标: $BUILD_DIR/icon.png"
    echo "📝 提示: 请将真实的应用图标替换为:"
    echo "   - macOS: $BUILD_DIR/icon.icns (512x512 或更大)"
    echo "   - Windows: $BUILD_DIR/icon.ico (256x256 或更大)"
    echo "   - Linux: $BUILD_DIR/icon.png (512x512 或更大)"
else
    echo "⚠️  未检测到 ImageMagick，跳过图标生成"
    echo "📝 请手动添加图标文件到 $BUILD_DIR/ 目录:"
    echo "   - macOS: icon.icns"
    echo "   - Windows: icon.ico"
    echo "   - Linux: icon.png"
fi
