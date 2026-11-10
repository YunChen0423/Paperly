#!/bin/bash
set -euo pipefail

package_dir="$(cd "$(dirname "$0")" && pwd)"
repo_dir="$(cd "$package_dir/../.." && pwd)"
app_dir="$repo_dir/.build/Paperly Companion.app"
download_dir="$repo_dir/public/downloads"
archive="$download_dir/Paperly-Companion-macOS.zip"

bash "$package_dir/build-app.sh"
mkdir -p "$download_dir"
ditto -c -k --sequesterRsrc --keepParent "$app_dir" "$archive"

echo "$archive"
