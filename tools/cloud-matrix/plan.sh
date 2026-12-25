#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# plan.sh <branch or commit>: the commit to build and, for every part, a key of the sources it is compiled from.
# Run in an empty folder. Only branches of ilynthn/MeguLit: a commit of a fork is refused.
set -euo pipefail
REF=$1 HARNESS=$2
git clone -q --bare --filter=blob:none https://github.com/ilynthn/MeguLit refs.git; cd refs.git
if sha=$(git rev-parse --verify --quiet --end-of-options "refs/heads/$REF^{commit}"); then :
elif [[ "$REF" =~ ^[0-9a-f]{7,40}$ ]] && sha=$(git rev-parse --verify --quiet "$REF^{commit}") && [ -n "$(git branch --contains "$sha")" ]; then :
else echo "::error::not a branch of ilynthn/MeguLit, or a commit on one"; exit 1; fi
own=$(sha256sum "$HARNESS/build.ps1" | cut -c1-16)
key() { local part=$1 want=$2 not=${3:-^$}; echo "$part=$part-$( (echo "$own"; git ls-tree -r "$sha" | cut -d' ' -f3- | grep -E "	($want)" | grep -vE "	($not)") | sha256sum | cut -c1-40)"; }
common='tools/(Build|build-env)\.ps1|Build\.ps1|native/native-builds\.json'
echo "sha=$sha"; echo "short=${sha:0:8}"
key hook32 "$common|native/(megulithook|mages|shared)/"
key hook64 "$common|native/(megulithook|mages|shared)/"
key dlls "$common|native/[^/]+/|native/vsx86\.cmd" 'native/(megulithook|mages|macos|text-detect|text-erase)/'
key bridge "$common|native/[^/]+$|engine/|services/original-engines/.*\.json|tools/build-(reader-bridge|tray-icon)\.ps1"
key desktop "$common|desktop/|web/.*\.html$|web/fonts/|tools/build-tray-icon\.ps1"
dump=$( (sha256sum < "$HARNESS/build-dump.ps1"; git ls-tree -r "$sha" | cut -d' ' -f3- | grep -E "	(native/runtimedump/|native/shared/)") | sha256sum | cut -c1-40)
echo "dump=dump-$dump"
echo "app=app-$sha-$own-${dump:0:8}"
