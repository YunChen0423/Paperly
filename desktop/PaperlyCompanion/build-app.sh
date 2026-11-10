#!/bin/bash
set -euo pipefail

package_dir="$(cd "$(dirname "$0")" && pwd)"
repo_dir="$(cd "$package_dir/../.." && pwd)"
app_dir="$repo_dir/.build/Paperly Companion.app"
contents_dir="$app_dir/Contents"
module_cache_dir="$repo_dir/.build/swift-module-cache"
scratch_dir="$repo_dir/.build/swiftpm"

mkdir -p "$module_cache_dir" "$scratch_dir"
export CLANG_MODULE_CACHE_PATH="$module_cache_dir"
export SWIFTPM_MODULECACHE_OVERRIDE="$module_cache_dir"
swift build --package-path "$package_dir" --scratch-path "$scratch_dir" -c debug
mkdir -p "$contents_dir/MacOS" "$contents_dir/Resources"
cp -f "$scratch_dir/debug/PaperlyCompanion" "$contents_dir/MacOS/PaperlyCompanion"
cp -f "$package_dir/Info.plist" "$contents_dir/Info.plist"
chmod +x "$contents_dir/MacOS/PaperlyCompanion"

# Swift signs the standalone executable ad hoc, but Gatekeeper validates the
# assembled .app bundle. Clear inherited metadata and seal the complete bundle
# so a downloaded development build is not reported as damaged.
xattr -cr "$app_dir"
codesign --force --deep --sign - --identifier app.paperly.companion "$app_dir"
codesign --verify --deep --strict "$app_dir"

echo "$app_dir"
