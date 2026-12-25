// SPDX-License-Identifier: GPL-3.0-or-later
// node make-branch-tests.cjs < MeguLit's .github/workflows/ci.yml > .github/workflows/branch-tests.yml
// The same jobs and the same shards as a pull request gets there, here: the checkout is main with the branch merged into it,
// so HEAD^1 is main as in a pull request's merge commit. Anything of ci.yml that this no longer recognizes stops it.
'use strict';
const once = (s, a, b) => { if (s.split(a).length !== 2) throw Error(`ci.yml: expected once: ${a}`); return s.replace(a, () => b); };
function make(ci) {
  ci = ci.replace(/\r/g, ''); const start = ci.indexOf('\njobs:\n'), full = ci.indexOf('\n  full-build:'); if (start < 0 || full < start) throw Error('ci.yml: jobs');
  let j = ci.slice(start + 7, full + 1);
  const tree = `      - name: main with the branch merged into it
        shell: bash
        run: |
          git init -q . && git remote add origin https://github.com/ilynthn/MeguLit
          git fetch -q --filter=blob:none origin "$MAIN" "$HEAD" && git checkout -q "$MAIN"
          git -c user.name=branch-tests -c user.email=branch-tests@users.noreply.github.com merge -q --no-ff -m merge "$HEAD"
`;
  j = j.replace(/ {6}- uses: actions\/checkout@v4\n(?: {8}with:\n(?: {10}.*\n)+)?/g, tree);
  if (/uses: actions\/checkout/.test(j)) throw Error('ci.yml: a checkout this does not know');
  j = j.replaceAll("[ '${{ github.event_name }}' = pull_request ]", 'true');
  j = once(j, "if ($env:GITHUB_EVENT_NAME -eq 'workflow_dispatch') {", 'if ($false) {');
  j = once(j, '  syntax:\n', '  syntax:\n    needs: commits\n');
  j = once(j, '  native:\n', '  native:\n    needs: commits\n').replaceAll('needs: syntax\n', 'needs: [commits, syntax]\n'); j = once(j, 'needs: [syntax, native]', 'needs: [commits, syntax, native]');
  j = j.replace(/^( {4}runs-on: .*)$/gm, '$1\n    env: { MAIN: "${{ needs.commits.outputs.main }}", HEAD: "${{ needs.commits.outputs.head }}" }');
  for (const [a, b] of [['JavaScript syntax', '语法检查'], ['Native helpers (cached by source)', '编译原生程序'], ['cargo check', '主程序 cargo check'], ['megulit-engine (cargo test)', '脚本引擎 cargo test'], ['Tests (shard ${{ matrix.shard }}/${{ strategy.job-total }})', '测试 ${{ matrix.shard }}/${{ strategy.job-total }}']]) j = once(j, `\n    name: ${a}\n`, `\n    name: ${b}\n`);
  if (/github\.event_name|HEAD\^2|secrets\./.test(j)) throw Error('ci.yml: something that only means anything in a pull request');
  return `# SPDX-License-Identifier: GPL-3.0-or-later
# Made by tools/cloud-matrix/make-branch-tests.cjs from MeguLit's own ci.yml. Not to be edited by hand.
name: 分支测试
run-name: "分支测试 \${{ inputs.ref }} \${{ inputs.tag }}"
on:
  workflow_dispatch:
    inputs:
      ref: { description: "Branch or commit of ilynthn/MeguLit", required: true }
      tag: { description: "Filled in by the local tool to find its own run", required: false, default: "" }
permissions:
  contents: read
concurrency: { group: "branch-tests-\${{ inputs.ref }}", cancel-in-progress: true }
jobs:
  commits:
    name: 取提交
    runs-on: ubuntu-latest
    timeout-minutes: 5
    outputs: { head: "\${{ steps.c.outputs.head }}", main: "\${{ steps.c.outputs.main }}" }
    steps:
      - id: c
        name: Only from a branch of ilynthn/MeguLit
        shell: bash
        env: { REF: "\${{ inputs.ref }}" }
        run: |
          git clone -q --bare --filter=tree:0 https://github.com/ilynthn/MeguLit refs.git && cd refs.git
          if sha=$(git rev-parse --verify --quiet --end-of-options "refs/heads/$REF^{commit}"); then :
          elif [[ "$REF" =~ ^[0-9a-f]{7,40}$ ]] && sha=$(git rev-parse --verify --quiet "$REF^{commit}") && [ -n "$(git branch --contains "$sha")" ]; then :
          else echo "::error::not a branch of ilynthn/MeguLit, or a commit on one"; exit 1; fi
          echo "head=$sha" >> "$GITHUB_OUTPUT"; echo "main=$(git rev-parse refs/heads/main)" >> "$GITHUB_OUTPUT"
${j}`;
}
module.exports = { make };
if (require.main === module) process.stdout.write(make(require('node:fs').readFileSync(0, 'utf8')));
