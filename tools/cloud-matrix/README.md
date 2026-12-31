# 云端并行实测

`.github/workflows/cloud-matrix.yml` 用托管的 Windows 机器实测 ilynthn/MeguLit 的一个分支：先编一次 MeguLit，再每台机器跑一部样本。汇总在本地解密后出，不占排队的机器。只能手动发起，需要仓库写权限；只接受 ilynthn/MeguLit 分支上的提交，来自 fork 的代码拿不到密钥。

    gh workflow run cloud-matrix.yml -f ref=<分支或提交> -f samples=S01-S04,S09 -f parallel=12

| 文件 | 做什么 |
|---|---|
| `build.ps1` | 用被测分支自己的构建脚本编出程序，再拼成能运行的目录。自检归 CI 和发版机，这里不跑 |
| `build-dump.ps1` | 从被测提交的源码编 `MeguLitDump32/64.dll`，放进程序，代替下载的运行时抓取包（发布的包可能比源码旧） |
| `prepare-machine.ps1` | 把新机器变成玩家的电脑：老游戏的运行库、虚拟声卡、1920×1080、MeguLit 的运行时包、断网 |
| `run-sample.cjs` | 跑一部：下载、加进库、学习模式启动、推进到正文、逐句截图、点词、选项、Alt+H、关掉 MeguLit |
| `guest/` | 起 MeguLit、调服务接口、读阅读层、截图和输入 |
| `samples.cjs` `seal.cjs` | 取样本清单、加密结果 |
| `installshield.cjs` | 不运行安装程序，直接拆开老的 InstallShield 安装包，逐个文件核对 MD5 |
| `test/` | 用假记录检查判法，不用游戏：`node --test tools/cloud-matrix/test/*.test.cjs` |

样本清单（`CLOUD_MATRIX_SAMPLES`）和口令（`CLOUD_MATRIX_KEY`）在仓库的 Actions 密钥里。日志只有样本编号、结论和原因代码；截图和日志加密后才上传，保留 3 天。样本只用作者或发行方自己公开的免费作品、体验版，以及官方免费引擎包加自写剧本，由机器直接从原地址下载，不进仓库和产物；清单里标了 `keep` 的下过一次后加密放进缓存（`kept.cjs`，对上哈希才用），原站关着也能跑。

译文用机翻：只放行服务进程出网，中转和上传都关着，其余程序仍然断网。

机器结论是按截图里字框位置的笔画多少判的，只用来分拣，最后以截图为准。

| 代码 | 意思 |
|---|---|
| `no-text` | 到时限没读到台词 |
| `not-drawn` / `original-visible` | 没画字 / 隐掉阅读层后原文还在 |
| `line-blank` | 有台词有译文，画面上却一个字都没有（两句以上） |
| `offset` / `outside` / `ghost` | 位置和原文对不上 / 字出窗口 / 上一句残留 |
| `word-dead` / `choice-dead` / `hotkey-dead` | 点词没反应 / 选项点不动 / Alt+H 没反应 |
| `not-restored` / `exit` | 关掉 MeguLit 后，画面更像藏着原文那张，不像 Alt+H 后的原画面 / MeguLit 没退掉，或游戏跟着没了（结果里的 `exit` 记着进程、窗口和系统的崩溃记录） |
| `no-translation` | 没有译文，或写着「翻译暂不可用」 |
| `not-back-alt-h` | 关掉 MeguLit 前，在当前句按 Alt+H，画面和藏着原文时一样：原文没回来 |
| `settings-screen` / `settings-stuck` | 点进了设置页（几句示例文字反复出现），退回去重来 / 退不出去 |
| `choice-unread` | 停住的画面上有成排能点的东西，点了就往下走，但 MeguLit 没认出来是选项。只有一处亮起或点哪都走的不算 |
| `megulit-panel-open` | MeguLit 的菜单或对话记录开着，脚本点关闭也没关掉 |
| `card-open` | 点词卡片点了 × 还没关掉 |
| `log-open` | 脚本没退出游戏自己的回想，按 Alt+H 和关掉后的恢复不下结论。只有这一条时结论是「没判完」（`unjudged`），不算 MeguLit 的问题，也不算通过 |
| `lost-after-log` | 从游戏的回想退回正文后，当前句和进去之前不一样：没画回来，或缺字 |
| `twitch-retyped` / `twitch-size` | 连续推进 10 句时逐帧看阅读页：已经出来的字一秒内整段没了又重来 / 字号或注音中途变了大小 |
| `game-black` | 停在一句上没人操作的 12 秒里，游戏画面一闪全黑两次以上（每次不超过 4 帧；更长的算游戏自己的淡出）。只有开着 MeguLit 时才数，要对照不开时用 `-f turns=black` |
| `turn-blink` | 推进一句时，同一页上本来就在、推进后也还在的字，中间少了一帧以上（至少两个字，且占一成）。按每秒 60 次的截屏判（`by screen`）；机器截不到这么快就按阅读页逐帧记录加窗口形状判（`by page`） |
| `turn-empty` | 换页时，旧句消失到新句第一个字出来超过两帧（34 毫秒）。`game` / `extra` 是按 MeguLit 日志分出来的游戏自己空的和多空的时间，`least` 从游戏画出第一个字算。日志不全，最后以开、关学习模式的逐句对照为准（`-f turns=on` 和 `-f turns=off` 各跑一遍） |
| `not-learned` | 学会以后再开，第一句不是马上藏原文、原位画字。结果里的 `starts` 记着首次、回标题重开（`reopen`，样本清单写了 `again` 才测）、读刚存的档（`load`，写了 `save`、`load` 两组步骤才测）、游戏和 MeguLit 都重启（`restart`）各从第几句起，首次以外都必须是 1 |
| `restart-unread` | 重启后没读到台词，没法判 |
| `log-line-bare` | 从回想退回后，当前句的注音或译文没了 |
| `log-overlap` | 回想页开着，MeguLit 的当前句还画在回想页的字上面 |
| `text-overlap` | MeguLit 自己画的两段文字叠在一起（当前句、译文、选项、选项译文互相比），隔 0.7 秒看两次都叠才算 |
| `option-bare` | 选项没有译文，或者有汉字却没有注音（MeguLit 画的选项和游戏自己画的选项都查） |
| `option-press` | 选项的注音或译文压进选项原字超过 2 像素 |
| `choice-after-log` | 停在选项时开一次回想，退出后选项上面的当前句或选项没一起回来 |
| `walk-lost` | RPG Maker：在地图上走了 45 步也没碰到下一段对话，读到的不到 4 句 |
| `button-dead` | 对话框写满三行时点游戏自己的按钮，被 MeguLit 接走了 |
| `stuck` / `lost-line` | 推不动了 / 有几句没画 |
| `download` `unpack` `no-program` `no-window` `game-exited` `dialog` | 样本自己没跑起来。结果里的 `alone` 是同一个程序不带 MeguLit 单独启动的情况，用来分清是机器缺东西还是 MeguLit 的问题 |
| （结果里的 `firstStart`） | 有的游戏在新机器上第一次启动会自己退出，不开 MeguLit 也一样，第二次正常（S16、S17 就是）。这时再启动一次，结论按第二次算，第一次的原因和崩溃记录记在这里 |
| `hung` | 超过时限没走完，后面写着停在哪一步 |
