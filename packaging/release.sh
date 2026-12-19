#!/bin/bash
set -euo pipefail
: "${VERSION:?}" "${TAG:?}" "${OUT:?}"
cp -r packaging/nix "$OUT/nextexplorer"
cd "$OUT"
for arch in amd64 arm64; do
  file="nextexplorer_${VERSION}_${arch}.deb"
  test "$(dpkg-deb -f "$file" Architecture)" = "$arch"
  test "$(dpkg-deb -f "$file" Version)" = "$VERSION"
done
jq -n --arg tag "$TAG" --arg version "$VERSION" \
  --arg amd64 "$(sha256sum *amd64.deb | cut -d' ' -f1)" \
  --arg arm64 "$(sha256sum *arm64.deb | cut -d' ' -f1)" \
  '{tag:$tag,version:$version,hashes:{amd64:$amd64,arm64:$arm64}}' >nextexplorer/release.json
tar czf nextexplorer-nix.tar.gz nextexplorer
sha256sum *.deb *.tar.gz >SHA256SUMS
