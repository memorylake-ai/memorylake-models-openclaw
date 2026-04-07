#!/usr/bin/env bash
# publish.sh — npm 发布流程脚本
# 用法:
#   ./scripts/publish.sh          # 默认 patch 升版
#   ./scripts/publish.sh minor    # minor 升版
#   ./scripts/publish.sh major    # major 升版
#   ./scripts/publish.sh beta     # 发布 beta tag（不升版本号）
#   ./scripts/publish.sh --dry-run # 仅预检，不发布

set -euo pipefail

BUMP="${1:-patch}"
DRY_RUN=false

if [[ "$BUMP" == "--dry-run" ]]; then
  DRY_RUN=true
  BUMP="patch"
fi

# ── 颜色 ────────────────────────────────────────────────────────────────────
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; NC='\033[0m'
info()  { echo -e "${GREEN}[✔]${NC} $*"; }
warn()  { echo -e "${YELLOW}[!]${NC} $*"; }
error() { echo -e "${RED}[✗]${NC} $*"; exit 1; }

# ── 前置检查 ─────────────────────────────────────────────────────────────────
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  npm publish 流程"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

# 检查 npm 登录状态
if ! npm whoami &>/dev/null; then
  error "未登录 npm，请先运行: npm login"
fi
info "npm 已登录: $(npm whoami)"

# 检查工作区是否干净
if [[ -n "$(git status --porcelain)" ]]; then
  error "工作区有未提交的变更，请先 commit 或 stash"
fi
info "工作区干净"

# ── 构建 ─────────────────────────────────────────────────────────────────────
info "构建中..."
if command -v pnpm &>/dev/null; then
  pnpm build
else
  npm run build
fi

# ── 测试 ─────────────────────────────────────────────────────────────────────
info "运行测试..."
if command -v pnpm &>/dev/null; then
  pnpm test
else
  npm test
fi

# ── 预检打包内容 ──────────────────────────────────────────────────────────────
info "预检打包内容:"
npm pack --dry-run

if $DRY_RUN; then
  warn "Dry-run 模式，跳过发布"
  exit 0
fi

# ── 升版本号 ──────────────────────────────────────────────────────────────────
if [[ "$BUMP" == "beta" ]]; then
  warn "Beta 发布，不升版本号"
else
  info "升版本号: $BUMP"
  npm version "$BUMP" --no-git-tag-version
  NEW_VERSION=$(node -p "require('./package.json').version")
  git add package.json
  git commit -m "chore: bump version to $NEW_VERSION"
  git tag "v$NEW_VERSION"
  info "版本已升至 $NEW_VERSION"
fi

# ── 发布 ─────────────────────────────────────────────────────────────────────
PKG_NAME=$(node -p "require('./package.json').name")
PKG_VERSION=$(node -p "require('./package.json').version")

if [[ "$BUMP" == "beta" ]]; then
  info "发布 beta: $PKG_NAME@$PKG_VERSION"
  npm publish --tag beta --access public
else
  info "发布: $PKG_NAME@$PKG_VERSION"
  npm publish --access public
fi

# ── 完成 ─────────────────────────────────────────────────────────────────────
echo ""
info "发布成功 🎉  $PKG_NAME@$PKG_VERSION"
echo "  npm: https://www.npmjs.com/package/$PKG_NAME"
echo ""
