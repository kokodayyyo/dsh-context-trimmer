# 上下文修剪器 · dsh-context-trimmer

在 DeepSeek Harness 里**手动、逐轮地修剪会话上下文**：把某轮中间的几十次工具调用与结果从「模型下一轮读到的内容」里移除，只保留提问和最终回答；也可以整轮移除、把若干轮压缩成一段摘要，或者清掉某一轮的系统注入上下文。

- 只改 **surface**（模型可见的派生消息），**不删日志**——聊天记录仍可完整回看。
- 每次修剪写成一个 **DSH 原生 compaction 事务**（`compaction/start → summary → compact-checkpoint → end`），不是自定义标记。
- 面板的每个按钮都由 **Host 亲自预判**；不可能点的按钮会禁用并在 tooltip 里说明原因。
- 支持 fork / 子会话，也支持「刚被自动压缩过」的会话。
- 2.3 起可以选择让**模型自己**做「只留问答」；2.4 起带确认卡片（三档：关 / 需确认 / 直接）；2.5 起「删除整轮」也按同样方式开放给模型；2.6 起「范围压缩为摘要」是第三个独立工具和第三个独立开关。
- 2.7 起新增独立「便签」：指定一个文件夹后，以 Markdown 文件保存便签，支持垃圾桶；每个会话可选 1–5 个便签强制注入每轮上下文（fork 继承）；第四个模型工具 `write_note` 可新建/更新便签，但没有删除工具。

当前版本 `2.10.1`，Host 构建号 `b32-summary-030`。

---

## 它解决什么问题

长会话里，一轮问答往往夹着几十次 `read` / `grep` / `bash`：文件内容、命令输出、重试记录全都还在上下文里。你只希望模型记得「我问了什么、它答了什么」，不希望它每轮重读那几十次中间过程。

自动压缩（compaction）解决的是「上下文快满了」，而这里解决的是「我想现在就删掉这一段，而且我知道我要删哪一段」。

---

## 安装

要求 **DSH ≥ 0.3.0-rc.1**（`engines.dsh` 同此写法）：本插件依赖 `session.append(events[])` 的原子批写、`compaction/start|summary|end` + `compact-checkpoint` 契约，以及 0.3 才有的**按 agent 工具限制**（`agent.ctx.tools.restrict`）。0.2 没有最后这条，开关会失效——`engines.dsh` 会把这种情况挡在启动阶段。

实测版本：**0.3.0-rc.4**（`dsh` / `dsh-tools` / `dsh-session` / `dsh-session-store` / `dsh-session-format-v3-to-v4` 均为该版本；两套测试都跑在这份安装上）。换版本后请重跑 `test-real.mjs`——它校验的是「本机这一份」而不是某个通用契约。

> `engines.dsh` 写的是 `>=0.3.0-rc.1`：semver 规则下 `>=0.3.0` **不**匹配 `0.3.0-rc.1`（rc 比正式版低），所以不能用前者。将来出现新的预发布线（例如 `0.4.0-rc.1`）时需要同步上调这个范围。

| 文件 | 作用 |
| --- | --- |
| `index.js` | Host 入口：注册 `/trim_context`，写 surface 压缩事务，并接线便签工具/命令 |
| `notes/*.js` | 便签 Host：Markdown 存储、frontmatter、会话选中 projection、运行时注入、HTTP API、写便签逻辑 |
| `frontend/client.js` | Web 入口：右侧栏修剪器、输入框按钮、降级面板、命令卡；加载便签 chunk |
| `frontend/client.notes*.js` | Web 便签 chunk 族：根入口只接线；样式、API/纯函数、共享控件、`useNotesWorkspace` 数据层、卡片、模态弹窗、页面、会话注入区分别独立成同目录 chunk（详见「开发」） |
| `cordis.patch.yml` | 启动时把插件插入插件树（`dsh.bundle.patch`） |
| `locale/zh.json`、`locale/en.json` | 插件元数据 |

安装/替换后**必须重启 DSH**（Host 半部分只在进程启动时加载）。面板 bundle 是否需要另行重载，取决于你的加载方式。

### 确认装对了版本

1. `/trim_context {"action":"build"}` → `Host 构建版本：b32-summary-030`
2. 面板头部徽章 → `全量 · b32-summary-030`

---

## 使用

### 打开面板

- 右侧栏 ✂️ 标签页「上下文修剪」；
- 或输入框右侧的 ✂️ 按钮；
- 若右侧栏不可用，会自动降级到输入框下方的面板。

### 面板里能看到什么

| 元素 | 含义 |
| --- | --- |
| `第 N 轮` | 按**表面顺序**编号；被移除的轮次保留占位行，后面的编号不会前移 |
| `第 N–M 轮 · 【已压缩】` | 一个压缩范围行；`N`、`M` 记录原始起止编号，后面的轮次编号继续保持不变 |
| `122 次工具调用` / `原 122 次工具调用 · 现 0 次` | 未修剪显示表面计数；修剪后同时给出「原 / 现」 |
| `系统注入 3 条（持久 1）` | harness 注入的条数；括号里是需要慎重清除的部分 |
| `【已修剪】` / `【注入已清】` / `【已移除】` / `【已压缩】` / `【进行中】` | 该轮状态 |
| `224 个节点` | 该轮在表面上占用的节点数 |
| `不可修剪：…` / `不可清除：…` | Host 明确拒绝时的原因（按钮同时置灰） |

### 面板动作

| 按钮 | 做了什么 | 模型下一轮读到 |
| --- | --- | --- |
| ✂️ **只留问答** | 折叠「本轮第一个含 `tool-call` 的 assistant」到「最后一个工具节点」 | **真实的最终 assistant 回答保留在检查点之后**；检查点只放一句说明。若该轮最后一条 assistant 本身带工具调用（没有纯文本回答），则回答文本被搬进检查点 |
| 🧽 **清注入** | 清掉本轮的一次性注入（`time-context` 等） | `（已清除的系统注入上下文）` |
| 🧽 **清持久注入** | 只在只剩持久注入时可用，二次确认后清除 | 同上 |
| 🗑 **删除本轮** | 整轮（含提问）替换 | `（原第 N 轮问答已由用户手动移除，内容已从上下文中移除）` |
| 💡 **压缩建议…** | 点按钮，输入轮次范围（如 `3-7`），把请求发给模型；模型在对话里给出摘要建议 | 不会自动写入；确认建议后再由模型工具或命令执行压缩 |

按钮是否可用由 Host 计算（`canTrim` / `canDelete` / `canStrip` / `canStripDurable` + `trimReason` 等），面板只渲染结论，因此不会出现「点了必失败」的按钮。

> 面板的「压缩建议…」只负责把轮次范围发给模型，由模型给出摘要建议；它不会自己写事务。真正写入仍走模型独立的 `compress_turns` 工具（确认卡片里是模型写的摘要）或手动命令。摘要非空、不超过 4000 字，且代码生成的「范围前缀 + 摘要」必须严格短于被折叠的原文；太短的范围会直接拒绝，因为压缩后反而变长。

> 压缩范围行可以**点击展开摘要全文**（包含代码生成的「范围前缀 + 摘要」，保留换行）：再点一次收起。检查点事件仍在当前已加载窗口内时直接展开；历史窗口之外的旧行会向 Host 发一条只读的 `compressed_summary` 请求，取回该检查点正文并按 `checkpointSeq` 缓存。展开/收起不会修改会话上下文，也不会触发任何修剪、删除或再次压缩。

> 注：修剪**不保留** `reasoning` 块，且预览与折叠都只取 `text` 块——reasoning 既不该进 user 消息，也不该出现在「回复」预览里。

### 让模型自己修剪 / 删除 / 压缩（2.3 起，2.6 起三个独立三档开关）

面板头部有三个互不影响的开关：**模型修剪 · 关 / 需确认 / 直接**、**模型删除 · 关 / 需确认 / 直接** 和 **模型压缩 · 关 / 需确认 / 直接**。它们对应三个独立的工具 `trim_context`、`delete_turn` 与 `compress_turns`：关掉一个不会影响另外两个，模型也绝不会看到自己无权调用的能力。

> 实现上：0.3 的 `tools.register(tool)` 已经不再接受 `when`，所以「关」是在该 agent 的 scope 上挂一条 `agent.ctx.tools.restrict({ deny: [...] })` 掩码（`agent/created` / `agent/disposed` / `set_tool` 命令触发重算），工具随之从它的 schema 里消失；`execute` 里还保留一次模式复查，兜住「开关翻转前已发出」的调用。
>
> 唯一的降级路径：如果宿主里 `restrict` 本身抛错（例如未来版本改了签名），掩码挂不上，工具会留在该 agent 的 schema 里——`execute` 仍会拒绝，但 token 照花，且只会在 console 留一行 `tool mask failed`。面板与徽章读的是命令状态，不会因此报错。

| 档位 | 行为 |
| --- | --- |
| **关**（默认） | 这个工具从模型的 schema 里消失——不花 token，也根本调不到 |
| **需确认** | 模型只能**提议**：写入前在输入区弹出确认卡片，写明要动哪几轮、理由、代价；用户同意才写 |
| **直接** | 模型不再询问就写。**不可撤销**，需要显式选到这一档；删除的直接档是红色，不是绿色 |

| | 行为 |
| --- | --- |
| 粒度 | **按会话**。A 会话的档位不影响 B 会话；**fork 从关开始**（不继承父会话的授权） |
| 生效时机 | 改档后**下一次模型请求**起可见 |
| 持久化 | 状态来自本会话自己的 `command/run` 记录，重启、重新打开会话都还在 |
| 最近 N 轮 | **插件保护最近 2 轮**：即使「直接」档，模型也碰不到它正在用的尾部（面板仍可手动操作） |
| 归属 | 模型触发的写入在 `summary.trimmer.by = "model"`，文案写「已由模型折叠 / 已由模型移除」，不会被记成用户操作 |

| 工具 | 动作 | 拿走了什么 |
| --- | --- | --- |
| `trim_context` | `list` / `trim` | 只拿走中间的工具过程；**提问与最终回答保留** |
| `delete_turn` | `list` / `delete` | **整轮问答一起拿走**（含你的提问），只留一行占位说明 |
| `compress_turns` | `list` / `compress` | **整段 from–to 轮一起拿走**，只留下代码前缀 + 你（模型）写的摘要；必须传入 `from`、`to`、`summary` |

「删除」比「修剪」更狠，所以卡片措辞、开关配色、说明文字都分开写；压缩有独立的开关和工具，执行路径（确认卡片、保留窗口、按当前表面重新规划）与另外两个一致。

#### 确认卡片长什么样

复用 DSH 自带的问题卡（输入区被它接管，不是浮层模态框）：

```
确认修剪
按建议修剪第 3 轮的上下文？
理由：这是实现轮，结论已落进 index.js / test-real.mjs
建议修剪：
- 第 3 轮 · 123 个节点 · 约 18.4k token · 写过 index.js、client.js
  问：按你的建议来
  答：实现完成，50/50 与 9/9 全绿
确认后：这些工具调用过程不再进入后续请求，提问与最终回答保留。
此操作不可撤销（日志仍在，但表面不会再展开）。
[ 确认修剪 ]  [ 取消 ]   [ 输入框：写下你的意见 ]
```

删除卡片同一形状，但把「提问与回答一起消失」写在最显眼的位置：

```
确认删除
按建议删除第 6 轮的问答？
理由：这轮只是为了核对版本号
建议删除：
- 第 6 轮 · 2 个节点 · 约 700 token
  问：现在呢？
  答：看得到，而且刚才已经用了一次…
确认后：这一轮的提问与回答一起从模型上下文中移除，只留一行占位说明。
此操作不可撤销（日志仍在，但表面不会再展开）。
[ 确认删除 ]  [ 取消 ]   [ 输入框：写下你的意见 ]
```

压缩卡片会展示起止轮次、原文/摘要体量和摘要正文：

```
确认压缩
按建议把第 3–7 轮压缩为摘要？
理由：这几轮是探索过程，结论已经在摘要里
建议压缩：第 3–7 轮（4 轮 · 47 个表面节点 · 约 18.4k token · 原文约 4200 字符 → 摘要 180 字符）
- 第 3 轮
  问：……
  答：……
...
摘要（180 字）：
……
确认后：这些轮次的提问、回答与工具过程一起从模型上下文中移除，只保留这段摘要。
此操作不可撤销（日志仍在，但表面不会再展开）。
[ 确认压缩 ]  [ 取消 ]   [ 输入框：写下你的意见 ]
```

这些卡片的结局一致：

| 用户动作 | 结果 |
| --- | --- |
| 点「确认修剪 / 确认删除 / 确认压缩」 | 写入；逐轮报告成功/失败 |
| 点「取消」 | 不写任何东西 |
| **跳过 / 空答案** | 按**取消**处理（安全默认，绝不会当成同意） |
| 在输入框写意见 | **不写**；把意见原样交回模型重新规划（模型被告知不要重复提议同一组） |

卡片 10 分钟无回应自动放弃；没有客户端接收提问、或在子代理里调用，都会明确报错而不是静默写入。

#### 模型看到什么

`list` 只返回**当前可修剪、且不在最近 2 轮内**的轮次（最多 40 条），每行是决策依据而非正文：

```json
{"turn":3,"userSeq":6016,"toolCalls":124,"chars":48210,
 "q":"按你的建议来","a":"实现完成，50/50 与 9/9 全绿",
 "profile":{"read":41,"grep":12,"edit":6,"pwsh":29},
 "wrote":["index.js","client.js","test-real.mjs"]}
```

- `profile` 区分探索型与落地型；`wrote` 是「结论已经外部化」的最强信号（只对 `write`/`edit` 这类工具生效，最多 6 条、只留末两段路径，`bash` 是已知盲区）；
- `chars` 是低成本体量代理；**精确 token 只在提议/`dryRun` 时计算**，避免每次 `list` 都给几十轮定价；
- `trim` / `delete` 支持 `turns: [1,2]` 一次确认、逐条执行；`compress` 接受 `from`、`to`、`summary`（区间两端都算；`from === to` 允许）；`dryRun: true` 只返回计划不弹窗。
- 三个上下文工具各自 `list` 自己那份：`trim_context` 返回 `trimmable`，`delete_turn` 返回 `deletable`，`compress_turns` 返回 `compressible`，互不依赖对方的开关；第四个工具 `write_note` 只做便签新建/更新，没有 `list`/删除动作。

`strip_injected` 仍是**面板专属**：清掉持久注入可能永久移除本会话的说明，那是对「环境」的决定，不是对「上下文体积」的决定。开关本身是命令，模型无法调用命令，所以它不能给自己授权。

### 命令行等价形式

```
/trim_context {"action":"list"}
/trim_context {"action":"list_json"}
/trim_context {"action":"compressed_summary","checkpointSeq":123}       ← 只读读取某段压缩摘要全文
/trim_context {"action":"trim_tools","turn":2}
/trim_context {"action":"delete_turn","turn":2}
/trim_context {"action":"compress_turns","from":2,"to":5,"summary":"……"}
/trim_context {"action":"strip_injected","turn":2}                      ← 只清瞬时注入
/trim_context {"action":"strip_injected","turn":2,"includeDurable":true} ← 清持久注入
/trim_context {"action":"set_tool","tool":"trim","mode":"ask"}          ← 模型修剪开关
/trim_context {"action":"set_tool","tool":"delete","mode":"ask"}        ← 模型删除开关
/trim_context {"action":"set_tool","tool":"compress","mode":"ask"}      ← 模型压缩开关
/trim_context {"action":"set_tool","tool":"note","mode":"ask"}          ← 模型写便签开关
/trim_context {"action":"set_notes","ids":["n-…"]}                      ← 当前会话的注入便签（最多 5 个；[] 清空）
/trim_context {"action":"set_tool","mode":"ask"}                        ← 省略 tool 即修剪（旧写法）
/trim_context {"action":"set_tool","enabled":true}                      ← 更旧的写法，等同修剪 mode:"ask"
/trim_context {"action":"repair"}                                       ← 闭合本插件遗留的未闭合事务
/trim_context {"action":"build"}
```

定位一轮：`label`（面板编号）→ `userSeq`（提问的日志序号，最稳）→ `startSeq`。三者**精确匹配**：给了 `userSeq` 却对不上（例如压缩后过期）会直接报「请刷新」，不会退化成猜。

---

## 便签（2.7 起）

### 先指定文件夹

左侧栏新增「便签」入口，打开独立页面「拾贴 Memoir」：暖色纸感点阵画布、悬浮玻璃顶栏、莫兰迪六色便签卡、底部滑动状态条、右侧「归档侧栏」、全局搜索下拉、主题色居中编辑弹窗与 Toast 撤销。**只去掉便签本身的拖拽移动**（也不保存便签板坐标/旋转）；卡片以固定响应式网格排列。

- **使用前必须先指定一个文件夹**；未指定时打开文件夹弹窗，不能新建/编辑便签，注入为空，模型写便签也会被拒绝。
- 每个便签是文件夹内的一个 `.md` 文件，带 frontmatter（id、标题、颜色、状态、标签、置顶、垃圾桶状态等）；正文是 Markdown，清单/代码/引用都是 Markdown 原文，不另存 JSON 数据库。代码便签把「说明 + 围栏代码块」存在同一份 Markdown 正文里。
- 只管理带 `dsh_note: 1` 标记的 Markdown；文件夹里的其他 `.md` 不会被改动。损坏的受管文件会报在文件夹设置弹窗里，不会被覆盖。
- **便签板**只显示待办便签：顶部 6 个色点直接换色；右上角展开、置顶、删除；点击卡片标题/正文/标签弹出居中编辑弹窗；清单便签可直接在卡片上勾选；底部「待办 / 已完成」胶囊支持点击任意位置或左右拖动切换；新建便签默认进入编辑器。置顶的待办便签排在便签板最前面，置顶的已完成便签在归档侧栏顶部「置顶」分组显示；同组内仍按原时间排序。
- **归档侧栏**收纳所有已完成便签，按完成日分组、支持「最新/最早优先」排序、独立搜索并用高亮标出命中内容；卡片可点击编辑、删除，或通过紧凑滑块转回待办。窄容器首次打开时自动收起，仍可从顶栏「已完成」展开。
- **全局搜索**（⌘/Ctrl+K）同时检索待办与已完成（不检索垃圾桶），结果前置【待办】/【已完成】标签、颜色点、高亮摘录，并提供「标为完成 / 转为待办」快捷切换；点击结果打开居中编辑弹窗。
- **居中编辑弹窗**继承便签主题色：顶部状态标签、6 色色点、置顶、关闭；控制条有可点击/拖动状态开关与时间信息，以及文本/清单/代码/引用四种类型切换；支持清单进度/添加/勾选/移除、代码说明+代码片段双编辑区、引用块、标签回车添加/删除。标题、正文等改动**自动保存**（防抖写入 Markdown），底部显示保存状态与「完成并关闭」。
- **主题**：可切换纸感亮色 / 暗夜模式（仅影响便签页面）；页面依据容器宽度自动调整顶栏换行、卡片列数与侧栏。
- 文件夹可在顶栏文件夹按钮打开的设置弹窗中更换；点击「选择文件夹…」通过 DSH 的 `uiWorkspace` 服务打开系统目录选择器，或直接输入绝对路径。弹窗同时显示解析警告与未加载文件原因。
- 写入采用“同目录临时文件 + 原子替换”；在 Windows 上若 `.md` 被编辑器、同步盘或杀毒软件临时占用导致 `EPERM/EACCES/EBUSY`，会自动重试，并依次回退到临时文件复制、原地写入（失败时恢复旧内容），错误提示会说明占用/只读原因。
- 居中编辑弹窗宽度保持原型上限 `630px`；高度按视口自适应 `height: min(69vh, 810px)`（在上一版 92vh/1080px 基础上降低 25%），文本/引用/代码编辑区会随弹窗伸展。

### 垃圾桶

- 便签页的「删除」只把便签**移入垃圾桶**（在 Markdown frontmatter 中标记 `trashed: true`），文件仍在原文件夹，不丢数据；底部 Toast 提供「撤销」可直接恢复。
- 顶栏「垃圾桶」视图以同样的便签卡片展示已删除便签，逐项提供**恢复**与**彻底删除**；彻底删除会弹出主题化二次确认（说明对应 `.md` 将被删除且无法恢复），确认后才真正删除。
- 垃圾桶中的便签不参与上下文注入，也不能编辑；恢复后如果仍在该会话的选中集合里，注入自动恢复。
- **模型没有删除、恢复或彻底删除工具**；垃圾桶只由用户在便签页操作。

### 每会话强制注入

- 在会话右侧栏的「上下文修剪器」里有独立的 **「便签注入」** 区域：每个会话各自选择最多 5 个便签（0 个 = 不注入）；选择只写进该会话自己的 `command/run`，不写便签正文。
- 可添加便签的搜索框默认**不展开列表**；聚焦或输入时弹出下拉框，空查询显示最近更新的 10 个便签，输入关键词后按标题、标签、正文逐步收窄并优先展示更准确的匹配，每条显示标题和正文摘要。已选中的便签与垃圾桶中的便签不会出现在候选里。每条候选有两个操作：
- **一次注入**：把便签标题与完整正文作为 DSH 原生引用（`insertQuote`）插入当前对话输入框，显示为紧凑的便签引用芯片；输入框中的可删除引用默认直接显示关闭 ×（不再只在悬停时显示），不自动发送，不改变持久注入选中集合。发送时 DSH 把它展开成 Markdown 引用块，模型收到完整正文；发送后它作为普通用户消息留在对话历史中。
  - **持久注入**：维持原逻辑，把便签加入当前会话的运行时注入选中集合（最多 5 个，每轮生效）。
- 选中的便签会通过 DSH 运行时上下文（`systemPrompt.context`，`required: true`）在每轮模型请求中强制注入；用户取消选择、便签进入垃圾桶或文件缺失时不会注入。
- **fork 继承选中集合**：fork 时子会话会拿到父会话当时选中的便签；此后父子各自修改互不影响。
- 选中 ID 记录在会话日志里，因此重启/恢复后仍保留；缺失或垃圾桶中的 ID 会在注入时跳过，并可在右侧栏「便签注入」中移除。
- 便签正文被编辑（含外部编辑器修改）后，下一次模型请求使用新正文。

### 模型写便签（第四个三档开关）

- 新工具 `write_note`：只能新建或更新便签（Markdown），**没有删除/归档/恢复/彻底删除动作**，也不能改文件夹或注入选中；写入的便签不会自动成为注入便签。
- 开关在右侧栏「便签注入」区域：`模型便签 · 关 / 需确认 / 直接`，默认关。
- 关：模型看不到 `write_note`；需确认：写入前弹出「确认写便签」卡片（展示标题、正文预览、理由），取消或输入意见不写；直接：直接写文件。
- 写开关按会话存放在自己的日志里，**fork 不继承**（和修剪/删除/压缩开关的权限规则一致；选中集合才继承）。
- 垃圾桶中的便签不能用 `write_note` 更新，需先在便签页恢复。
- 没有删除工具并不等于对文件绝对保护：如果 agent 同时拥有普通 shell/文件工具，仍可能接触该文件夹。

---

## 原理：一次修剪 = 一个压缩事务

```
compaction/start    { compactionId, sourceCommandId, turn: null | N }
compaction/summary  { compactionId, summary: [{type:'text', text:'…'}],
                      shadowedRange: {start, end}, shadowedSeqs: [...],
                      shadowedTokenCount, provider, model,
                      trimmer: { mode, label, userSeq, by: 'user' | 'model',
                                 labelEnd?, endUserSeq? } }
user/message        source: { kind: 'compact-checkpoint', compactionId }
                    surfaceOp: { op:'replace', startSeq, endSeq }
                    sourceEventSeqs: [startSeq, summarySeq, ...被折叠的表面节点]
compaction/end      { compactionId, turn }
```

为什么是这个形状：

1. **四条事件一次原子批写**：`session.append([start, summary, checkpoint, end])`。批写会先在隔离的 surface fold 上校验全部成员，再一起落盘——任一条被拒，日志与表面都不动。所以不存在「写了一半的事务」，也就不需要事后修补。
2. **校验发生在两处，且不对称**：写入时（`dsh-session`）只查表面元数据是否可折叠——`replace` 端点必须已存在且更早、`sourceEventSeqs` 必须覆盖每一个被遮蔽的节点。**括号是否嵌套、`turn` 是否等于打开的轮次、成功 end 前是否已有 summary、检查点是否落在自己的事务里，这些只在恢复时（`dsh-session-format-v3-to-v4`）校验。**（0.2.x 起如此；更早的 `@deepseek-ai/dsh-compaction` 曾用 `lib/types/invariant.js` 在每次 append 上做全量校验，那个文件已经不存在了。）
3. **token 计量与聊天渲染都认它**：`shadowedTokenCount` 让占用统计正确。
4. **身份只认结构化字段**：`summary.trimmer`。摘要正文由模型生成（后续压缩可能复述它，提示注入也能塑造它），所以「能不能折叠 / 能不能 repair」只由 `trimmer` 与 `command/run` 决定，正文一律不参与安全判断。
5. **与真实 compaction 互斥**：日志里有未闭合的 `compaction/start` 时本插件拒绝写入；`repair` 只肯闭合「summary 带结构化 `trimmer`」或「`sourceCommandId` 指向一条 `/trim_context` 的 `command/run`」的事务——后者让「`start` 落地、summary 没写成」这种最坏情况也能救。
6. **外部检查点是边界**：本插件不认识的 `compact-checkpoint`（自动压缩留下的）不属于任何一轮，也不会被并进下一轮——所以「刚压缩完的会话」里第一轮仍然可以删除/修剪。

坐标系只有一个：**替换事件的 `seq` 在日志尾部、位置却在表面中间**，所以所有范围都按 `session.surface.nodes` 的**下标**计算，只在两端换回 seq；`shadowedSeqs` 就是那段的切片。

> `compaction/start.turn` 是**括号的归属**（必须等于当时打开的轮次，空闲时为 `null`），不是「我修的是第几轮」——后者只看 `summary.trimmer.label`。自动压缩在同一前提下压更早的区段，语义与此一致。
>
> 范围压缩复用完全相同的四事件形状：一次 `replace(startSeq, endSeq)` 覆盖从第 x 轮起点到第 y 轮终点的整段表面节点，`trimmer` 额外记录 `labelEnd` / `endUserSeq`，检查点正文为「代码生成的范围前缀 + 摘要」。**不是**先删 x–y-1 再改 y 多次写入。

### 兼容旧数据

1.x 写下的三种 `context-trimmer-*` 标记仍会被识别（显示【已修剪】/【已移除】/【注入已清】），但插件不再写入它们。

---

## 安全边界：什么时候会拒绝

| 拒绝原因 | 为什么 |
| --- | --- |
| 另一个压缩事务未结束 | 嵌套括号会让日志进入非法状态；可用 `repair` 收尾 |
| 第 N 轮还在进行中 | 后续内容会落在标记之后，等于没修剪 |
| 还有工具调用未返回结果 | 删掉声明会让随后返回的 `tool/result` 变成孤儿，provider 直接 400 |
| 工具调用跨越相邻提问 / 卷进上一个提问 | 折叠会把用户 typed 的另一条提问一起删掉 |
| 压缩范围包含外部检查点或已压缩摘要 | 会把别人的整段摘要或已压缩结果再次吃掉；端点已移除/已压缩也会被拒绝 |
| 摘要为空、超过 4000 字、替换后不比原文短 | 压缩必须实际缩短上下文；太短的范围直接拒绝 |
| 压缩区间内任一轮进行中或有工具调用未返回 | 与删除/修剪同一套配对与运行态保护 |
| 外部压缩检查点落在目标轮内部 | 会把别人的整段摘要吃掉（正常情况下它自己就是边界，不会落在轮内） |
| 只剩持久注入却未确认 | 宿主不会自动补发 |
| 参数非法 / 会话不在内存 / 未知 action | 命令层错误 |

工具调用与结果**永远不会被拆开**：跨度会双向扩张直到每一对 `tool-call` ↔ `tool/result` 都落在同一段里。

---

## 注入分两档：瞬时 vs 持久

| 档位 | kinds | 语义 |
| --- | --- | --- |
| **瞬时**（默认清除） | `time-context` | 每轮重发，删掉无副作用 |
| **持久**（需二次确认） | `runtime-context`、`skill-catalog`、`skill-invocation`、`model-selection`、`working-directory`、`user-approval`、`tmux-context` | 宿主**只在其内容/状态变化时**重发；清除后本次会话可能永久失去这段说明 |

**绝不触碰**：`compact-checkpoint`、`user-question-reply`、`goal`、`team-message`、`agent-message`、`agent-instructions`，以及任何未知 kind。

---

## fork / 子会话

- **读**：统计使用整条日志（含 fork 继承的前缀）。只用 `ownEvents()` 会把继承历史的工具调用数读成 0。
- **写**：压缩事务只追加到子会话的日志；父会话不受影响。
- 继承来的轮次同样是当前表面节点，可以正常修剪。

---

## 排查

| 现象 | 处理 |
| --- | --- |
| 头部显示 `本地` / `窗口内` 而不是 `全量 · b31-…` | Host 没返回轮次：确认 Host 半部分已加载，点「刷新」 |
| 警告「命令已发送，但…上下文表面没有变化」 | 看它下面有没有「Host 拒绝了本次操作：…」，那才是真实原因 |
| 「另一个压缩事务尚未结束」 | 本插件或压缩插件留下的未闭合括号。先等真正在跑的压缩结束；若是 `/trim_context` 打开的（2.2 起批写不会留下，旧版本可能），执行 `{"action":"repair"}` |
| 按钮置灰 | 悬停看 tooltip，或看行下的「不可修剪/不可清除」原因 |
| 面板里某轮删不掉但按钮可点 | 说明 Host 与面板版本不一致：确认 build 号一致后重装 |
| 头部的 build 号不是 `b32-summary-030` | 对应的半部分还是旧代码：重装并重启 |
| 只有「模型修剪」按钮、没有「模型删除 / 模型压缩」按钮 | 客户端是新的但 Host 是旧的（`list_json` 里没有 `deleteTool` / `compressTool`）：重启 DSH |
| 模型删除按钮一直显示「关」 | 删除开关和修剪开关是**两个**开关；确认你点的是右边的那个 |
| 模型说没有 `delete_turn` 工具 | 删除开关在「关」，或这是另一个会话（档位按会话隔离），或 fork（fork 从关开始） |
| 模型说没有 `compress_turns` 工具 | 压缩开关在「关」，或这是另一个会话，或 fork（fork 从关开始） |
| 开关一直显示「关」 | 开关状态读的是 Host 的 `list_json`；先确认头部是 `全量 · b31-…`，再点「刷新」 |
| 模型说没有 `trim_context` 工具 | 开关在「关」，或这是另一个会话（档位按会话隔离），或 fork（fork 从关开始） |
| 模型提议修剪但没弹卡片 | 没有客户端接收提问（会明确报错），或在子代理里调用 |
| 卡片一直挡着输入区 | 10 分钟会自动放弃；也可以点「取消」 |
| 「右上角的占用圈」没变 | 上下文占用在**下次发送消息后**才重算 |

---

## 开发

```
index.js                  Host 入口：命令、表面折叠、压缩事务、动作预判、便签接线
notes/markdown.js         Markdown frontmatter 解析/序列化
notes/store.js            便签文件夹、缓存/监听、垃圾桶、原子写
notes/selection.js        会话选中日志解析、session projection、fallback 扫描
notes/host.js             HTTP API、运行时注入、projection/路由接线
frontend/client.js                修剪器 Web 入口；deps 只有便签入口 chunk
frontend/client.notes.js          便签入口/接线（87 行）：chunk 依赖表 + slot 注册 + 测试导出
frontend/client.notes.styles.js   作用域化 Memoir CSS + 注入区 CSS（只保留实际用到的参考稿样式）
frontend/client.notes.shared.js   API 客户端、调色板/类型常量、时间与 Markdown/清单/代码纯函数
frontend/client.notes.ui.js       图标、状态标签、搜索高亮、待办↔已完成滑动胶囊
frontend/client.notes.data.js     useNotesWorkspace：文件夹/便签状态、串行自动保存、归档/搜索/弹窗动作
frontend/client.notes.cards.js    便签板卡片、垃圾桶卡片
frontend/client.notes.modals.js   主题色编辑弹窗、文件夹设置弹窗、彻底删除确认弹窗
frontend/client.notes.page.js     页面装配：顶栏/全局搜索/便签板/归档侧栏/模态层
frontend/client.notes.inject.js   会话右侧栏的便签注入选择器 + 模型写便签开关
test-synthetic.mjs                合成会话 + notes/selection/tool + 多 chunk loader 测试
test-real.mjs                     真实 DSH 模块/真实 Session 回归
cordis.patch.yml                  插件插入补丁
locale/*.json                     元数据
```

便签 UI 不混入修剪器源码，也拆成了多个包内 chunk（DSH 0.3 的 `deps: ['./client.<name>.js']` + `chunk:'client.<name>.js'`，入口只做接线）。依赖是单向的：`shared` → `ui/data/cards/modals` → `page`；`styles` 只被 `page/inject` 读取；没有循环依赖。`styles` 已去掉参考稿里仅供原型展示的 View B/C 选择器和运行时 CSS 解析器。便签 Host 逻辑在 `notes/`，`index.js` 只保留命令/工具掩码接线。运行时依赖为 `js-yaml`、`zod`。

### 测试

```bash
npm test                                        # 合成用例 + 真实模块（装了才有）
TRIMMER_LOG=<session.v4.jsonl.zstd> npm test     # 额外回放一个真实会话并执行一次修剪
DSH_MODULES=<...>/node_modules node test-real.mjs # 显式指定 DSH 包目录
```

两套测试各有分工，不要用一个代替另一个：

- **`test-synthetic.mjs`（99 例）**用 `FakeSession` 复刻 `dsh-session` 的 surface fold 与**写入时**的校验，证明插件自身的逻辑自洽（跨度选择、轮次分组、范围压缩与标签保持、压缩摘要全文读取、planner 与面板一致、批写原子性、四个模型工具各自的档位/确认/反馈/保留窗口/互不越权）。便签用例覆盖文件夹前置条件、Markdown frontmatter/垃圾桶/彻底删除/外部编辑、选中上限与注入文本、注入搜索的近期 10 条与关键词收窄、一次注入的全文引用与输入框聚焦、置顶排序、fork 继承与父子隔离、`write_note` 的 ask/direct/取消/反馈、以及独立 chunk 的加载交接。它还带一个 `assertRestorable()`，把**恢复时**的规则复刻出来，成功路径都会跑一遍。
  **它不能证明「写进当前 DSH 是合法的」**——那是另一回事。
- **`test-real.mjs`（13 例）**直接 import 真实的 `@deepseek-ai/dsh-session`、`dsh-session-store`、`dsh-session-data`、`dsh-session-format-v3-to-v4` 与 `dsh-tools`（0.2 上自动退回 `Session.create`，0.3 上用 `Session.fromData`），用真 `Session` 驱动插件，再把整条日志喂给真解码器与 `restoreReleasedV4Artifact`，断言「这个会话重启后能打开」。其中五例涉及模型工具/便签：**在模型的一步中间写检查点**（修剪、删除、压缩各一例）、**四个工具定义都能通过真实注册表的 schema 校验**，以及**真实 Session 的便签选中进入运行时上下文、`write_note` 写 Markdown 文件**；真实压缩用例还会核对 `compressed_summary` 返回完整 checkpoint 正文且不改动日志。DSH 的包不在本仓库里，所以这个文件是**可选**的：找不到模块时打印 SKIP 并 exit 0（`npm test` 仍绿）。真实便签测试不接触用户的 `~/.dsh`：测试进程把 `DSH_HOME` 指向临时目录。

首选的 `DSH_MODULES` 来源就是**安装目录里的那一份**——Desktop 的包在 `app.asar` 内，普通 `node` 读不了，用运行时的 Electron 跑：

```powershell
$env:ELECTRON_RUN_AS_NODE = '1'
$env:DSH_MODULES = 'D:\DSH\resources\app.asar\dsh\node_modules'
& "D:\DSH\DeepSeek Harness.exe" .\test-real.mjs
```

覆盖重点：

- 四个动作（修剪、删除、范围压缩、清注入）的事务形状、字段、配对完整性；成功写一律通过 `assertRestorable`；失败写**一个字都不落**（不是「补一条 error end」）；
- **外部压缩检查点是边界**：不被并入下一轮、不被折叠、前一轮仍可操作；压缩后遗留的 retained tail 不被误算进下一轮；文本冒充标签不会获得所有权；
- 修剪后保留真实 assistant 回答、删除/修剪互不阻塞；
- 进行中 / 已结束但工具未返回 / 跨提问扩张 / 未闭合括号 / 持久注入二次确认；
- `repair`：能关自己开的孤儿括号（凭 `trimmer` 或 `command/run`），关不了别人的；
- fork 继承前缀的统计与修剪；
- 面板与 Host 对同一日志（含外部检查点）逐字段一致；Host 的 JSON 转储**不含对话正文**；
- 成功判据（trim / strip / delete / compress）；命令 id 与 provider/model 路由；token meter 路径；命令卡只折叠 JSON、保留 `list` 的多行报告。

### 接口契约

| 半部分 | 依赖 | 注册 |
| --- | --- | --- |
| Host | `commands`、`sessions`；可选注入 `tools`、`systemPrompt`、`sessionProjections`、`connection`，经 `ctx.get` 使用 `userQuestions` / `tokenMeter`；`userQuestions` 不在时「需确认」档拒绝写入 | `commands.register({name:'trim_context', handler})`，返回 `{kind:'success'|'error', text}`；`ctx.inject(['tools'], …)` 注册 `trim_context` / `delete_turn` / `compress_turns` / `write_note` 四个工具；0.3 起开关通过 `agent.ctx.tools.restrict({ deny: [...] })` 掩码实现。便签额外注册 `systemPrompt.context`（name `context-trimmer:notes`，order 300，`required:true`，`interpolate:false`）、`sessionProjections` 单元 `contextTrimmerNoteSelection`（fallback 为完整日志增量扫描）、以及 `/api/context-trimmer/notes/*` 的 `connection.fetch.register` 路由 |
| Web | `slots`、`remote` | 修剪器：`sidebar.right.pane.tab` / `.title`、`conversation.input.right`、`conversation.composer.dock`、`conversation.chat.commandview`，`ctx.inject(['sidebarRight','sidebarRightTabs'])`；便签：`sidebar.panellist`（id `context-trimmer-notes`）、`main`（同 key）；两者通过包内 chunk `./client.notes.js` 解耦 |

改这个插件时最容易踩的三个坑：**范围必须用表面下标**、**写入必须是四条事件的一次批写**、**不属于本轮的表面节点不能借 `pending` 混进下一轮**。便签额外两条：**选中集合必须读取包含 fork 继承前缀的完整事件（不能用 `ownEvents`）**、**注入 provider 是同步的，磁盘读取只能进缓存/响应式刷新，不能放进 `text` 回调**。

---

## 已知限制

- 只能在**已加载到内存**的会话上操作；闲置被回收的会话会返回「不在内存中」。
- 只把 `source.kind === 'user'` 的 message 当作提问边界。
- 一轮内的 `reasoning` 不保留；没有纯文本回答的轮次会得到一个占位说明。
- 折叠后不会立刻重算上下文占用，需等下一次发送。
- **面板数据通道**：每次刷新仍会通过 `command/done` 的文本携带一次结构化行数据（不含对话正文；1000 轮约 200KB），因而会写进会话日志。彻底的解法是给面板单独注册一个 remote 端点；这需要改动 Host/Web 两半的传输层，留作下一轮。
- 窗口外的压缩行首次展开时，会通过 `/trim_context {"action":"compressed_summary","checkpointSeq":…}` 读取该检查点正文；这条命令的 `command/done` 会把摘要文本写进会话日志，面板会话内会按检查点缓存，后续收起/展开不重复请求。该操作只读，不改变模型可见的 surface。
- 面板里的问答预览来自**已加载的窗口**；窗口之外的轮次只显示结构性信息（轮次号、工具调用数、注入条数）。这是为了避免把对话正文复制进命令日志。
- **模型可修剪 / 可删除 / 可压缩 / 可写便签**各自打开后，每次请求多约 400 token 的工具 schema；关掉即消失（四个都关则零）。
- 确认卡片是 DSH 的问题卡，不是浮层模态框；等待期间该工具调用处于「未返回」状态（实测：此时杀掉进程，会话仍能正常恢复）。
- 子代理里无法弹确认卡片（平台限制），只能改用「直接」档或用面板。
- 模型只能操作**已结束**的轮次；它看不到问答正文之外的任何内容，也看不到轮次目录以外的历史。
- 模型删除拿走的是**整轮问答**（含用户的提问），只留一行占位；这是模型上下文工具里更不可逆的那个，所以直接档配色是红的，确认卡片的措辞也单独写。
- 压缩生成的摘要行是**惰性行**：可以点击查看摘要全文，但不能再被修剪、删除或再次压缩（原文仍完整留在日志里）。范围压缩本身也**不可撤销**。
- 范围压缩的摘要由模型或用户填写；代码只生成范围前缀并校验非空/长度/必须缩短，不保证摘要的语义质量，因此**确认卡片会完整展示摘要**，`ask` 档建议保持开启。
- 确认卡片的**超时分支没有单元测试**（需要假计时器），只做过人工验证。
- 便签正文上限为 8000 字符，单个便签文件由插件按 frontmatter + Markdown 管理；外部编辑器修改会在下次列表刷新（或文件监听触发时）生效，不会静默覆盖未管理的 Markdown。
- 注入的便签是 DSH 运行时上下文的 user 快照（`<system-reminder>`），不是 system prompt section；用「清持久注入」清掉后，下一次模型组装仍会重新生成（符合强制注入）。
- 便签选择集合存会话日志、按会话独立；fork 继承，但模型写便签的三档开关不继承。外部编辑器修改 Markdown 时请保留 `dsh_note: 1` 和合法 frontmatter。
- `systemPrompt.context` 回调是同步的，Host 从内存缓存读取便签；文件夹扫描与文件写入异步串行化。
- 便签前端拆为 `frontend/client.notes*.js` 多个包内 chunk（根入口只接线；样式、数据层、卡片、模态弹窗、页面、注入区、共享层各自独立），Host 便签代码在 `notes/`。当前 Client 入口 `frontend/client.js` 与便签 chunk 均通过包内 `exports`/`deps` 加载（不是打包器产物）；参考稿 CSS 在独立的 `client.notes.styles.js` 中并作用域限定到 `.ctr-notes-root`。
- 便签卡**不支持拖拽移动、旋转或自定义坐标**（按固定响应式网格排列）；状态胶囊的点击/左右拖动、弹窗自动保存、归档侧栏和全局搜索等参考稿交互均已实现。代码便签的说明+代码存放在同一份 Markdown 正文（说明 + 围栏代码块），不另建 JSON 字段。
- 压缩事务要求写入时**没有其他未闭合的压缩事务**；正在自动压缩时请稍后重试或用 `repair`。
