#!/bin/bash
# Build inside node:26.15.1-bookworm-slim in a fresh checkout.
set -euo pipefail
: "${REVISION:?}" "${VERSION:?}" "${OUT:?}"
arch=$(dpkg --print-architecture)
case $arch in amd64) cpu=x64 ;; arm64) cpu=arm64 ;; *) exit 1 ;; esac
stage=$(mktemp -d)
app=$stage/usr/lib/nextexplorer
mkdir -p "$app/bin" "$stage/DEBIAN" "$OUT"
export npm_config_nodedir=/usr/local
npm ci -w frontend --no-audit --no-fund
npm run -w frontend build -- --sourcemap false
npm ci -w backend --omit=dev --no-audit --no-fund
npm_config_build_from_source=true npm rebuild @homebridge/node-pty-prebuilt-multiarch
install -m755 /usr/local/bin/node "$app/bin/node"
cp -a backend/src node_modules package.json "$app/"
if test -d backend/node_modules; then cp -a backend/node_modules "$app/src/"; fi
cp -a frontend/dist "$app/src/public"
printf '%s\n' "$REVISION" > "$app/revision"
# Keep only the current platform's SQLite binding and the locally built PTY.
find "$app/node_modules/better-sqlite3/prebuilds" -name '*.node' ! -name "linux-$cpu.node" -delete
find "$app/node_modules" -type l -name finder -delete
test -f "$app/node_modules/@homebridge/node-pty-prebuilt-multiarch/build/Release/pty.node"
(cd "$app"; bin/node -e 'require("better-sqlite3")(":memory:").close(); require("sharp"); require("@homebridge/node-pty-prebuilt-multiarch")')
install -Dm755 packaging/launcher "$stage/usr/bin/nextexplorer"
install -Dm644 packaging/debian/nextexplorer.service "$stage/lib/systemd/system/nextexplorer.service"
install -m755 packaging/debian/{postinst,prerm} "$stage/DEBIAN/"
install -Dm644 LICENSE "$stage/usr/share/doc/nextexplorer/copyright"
cat >"$stage/DEBIAN/control" <<CONTROL
Package: nextexplorer
Version: $VERSION
Architecture: $arch
Maintainer: NextExplorer maintainers <noreply@github.com>
Section: web
Priority: optional
Depends: libc6 (>= 2.36), libstdc++6, libatomic1, ca-certificates, adduser, perl
Recommends: 7zip | p7zip-full, ffmpeg, ripgrep, rsync, poppler-utils, rclone
Homepage: https://github.com/CorrectRoadH/NextExplorer
Description: Self-hosted NextExplorer file manager with a private Node runtime
CONTROL
dpkg-deb -Zxz -z3 --root-owner-group --build "$stage" "$OUT/nextexplorer_${VERSION}_${arch}.deb"
