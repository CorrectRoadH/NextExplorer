#!/bin/bash
set -euo pipefail
apt-get update -qq
apt-get install -y --no-install-recommends curl /out/*.deb
test ! -e /usr/lib/nextexplorer/src/plugins/default/veracrypt.plugin.ts
runuser -u nextexplorer -- sh /smoke.sh
apt-get install --reinstall -y --no-install-recommends /out/*.deb
runuser -u nextexplorer -- sh /smoke.sh
dpkg --remove nextexplorer
