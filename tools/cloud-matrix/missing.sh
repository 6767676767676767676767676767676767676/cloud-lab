#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# missing.sh <plan.sh output>: what of this commit is not kept yet. What another run is compiling right now is waited for, not compiled twice.
set -euo pipefail
. "$1"; names='hook32 hook64 dlls bridge desktop dump'; api="repos/$GITHUB_REPOSITORY/actions"
kept() { gh api --paginate "$api/caches?per_page=100" --jq ".actions_caches[] | select(.ref == \"refs/heads/main\" or .ref == \"$GITHUB_REF\") | .key" > kept.txt; }
has() { grep -qxF "$1" kept.txt; }
for ((i = 0; i < 100; i++)); do
  kept; if has "$app"; then echo 'made=true'; echo 'parts=[]'; echo 'keys={}'; exit 0; fi
  : > busy.txt; for s in in_progress queued; do gh api "$api/runs?status=$s&per_page=100" --jq ".workflow_runs[] | select(.id != $GITHUB_RUN_ID and (.head_branch == \"main\" or .head_branch == \"$GITHUB_REF_NAME\")) | .id"; done | sort -u > runs.txt
  while read -r r; do gh api "$api/runs/$r/jobs?per_page=100" --jq '.jobs[] | select(.status != "completed") | .name' >> busy.txt; done < runs.txt
  out=(); wait=''; for n in $names; do k=${!n}; if has "$k"; then :; elif grep -qF "${k:0:$((${#n} + 9))}" busy.txt; then wait="$wait $n"; else out+=("$n"); fi; done
  if [ -z "$wait" ] && grep -qF "拼成完整程序 ${app:4:8}" busy.txt; then wait=app; fi
  [ -z "$wait" ] || [ ${#out[@]} -gt 0 ] && break # compile what is left first; the rest is there by then, or waited for below
  echo "waiting for$wait, which another run is compiling" >&2; sleep 25
done
echo 'made=false'; echo "parts=$(printf '%s\n' "${out[@]}" | jq -Rnc '[inputs | select(. != "")]')"
echo "keys=$(for n in $names; do echo "$n ${!n}"; done | jq -Rnc '[inputs / " " | {(.[0]): .[1]}] | add')"
echo "labels=$(for n in $names; do echo "$n ${!n}"; done | jq -Rnc --argjson w '{"hook32":"32 位钩子","hook64":"64 位钩子","dlls":"其余原生程序","bridge":"HookBridge 和脚本引擎","desktop":"主程序","dump":"运行时抓取"}' '[inputs / " " | {(.[0]): ($w[.[0]] + " " + .[1][0:(.[0] | length) + 9])}] | add')"
