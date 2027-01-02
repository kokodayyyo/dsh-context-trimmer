# 维护与更新指南 · dsh-context-trimmer

本文给维护者（包括接手的 Agent）使用，记录**怎么改、怎么测、怎么发版、怎么应对 DSH 升级、怎么维护插件市场条目**。安装、使用、界面说明和已知限制仍以 [README.md](README.md) 为准。

## 0. 当前基线

2026-12-20 的基线：

| 项目 | 值 |
| --- | --- |
| npm 包名 | `@local/dsh-context-trimmer`（仅供本地 `link:`，未发布 npm） |
| 版本 | `2.11.2` |
| Host 构建号 | `b32-summary-030`（`index.js` 的 `HOST_BUILD`） |
| 实测 DSH | `0.3.0-rc.4` |
| `engines.dsh` | `>=0.3.0-rc.1` |
| 仓库 | https://github.com/kokodayyyo/dsh-context-trimmer，分支 `main` |
| 测试 | 合成 `103/103`，真实模块 `13/13` |

改代码后至少检查：`package.json` 的 `version`、`index.js` 的 `HOST_BUILD`（只在 Host 行为/输出有变化时上调）、`README.md` 里的版本号 / 构建号 / 用例数。

## 1. 文件地图

| 文件 | 职责 |
| --- | --- |
| `index.js` | Host 入口：`/trim_context` 命令、轮次识别、四个模型工具（`trim_context` / `delete_turn` / `compress_turns` / `write_note`）、四档三态开关（`trim` / `delete` / `compress` / `note`）、确认卡片接线、表面 replacement 写入 |
| `notes/markdown.js` | 便签 Markdown frontmatter 读写、ID/文件名/字段校验 |
| `notes/store.js` | 选定文件夹的便签库、监听/缓存、原子写、垃圾桶/恢复/彻底删除、`write_note` 计划/提交 |
| `notes/selection.js` | 会话 `set_notes` 命令解析、`sessionProjections` 定义、fallback 完整日志增量扫描 |
| `notes/host.js` | 可选服务接线：会话投影、`systemPrompt.context`、`connection.fetch.register` HTTP API；供 `index.js` 调用的 facade |
| `frontend/client.js` | Web 入口：右侧栏面板、输入框按钮、降级面板、三档开关、压缩建议输入框、确认卡片接入；`deps` 声明并加载 notes chunk |
| `frontend/client.notes*.js` | Web 便签模块族（均为包内 chunk）：`client.notes.js` 只做接线；`styles` 为作用域化 CSS；`shared` 为 API/纯函数；`ui` 为图标/标签/状态胶囊；`data` 为 `useNotesWorkspace` 状态与保存队列；`cards`/`modals`/`page`/`inject` 分别负责卡片、模态弹窗、页面装配与会话注入区。新增/删除 chunk 时必须同步入口的 `deps`、各 chunk 的 `deps` 以及 `test-synthetic.mjs` 的 loader 断言 |
| `cordis.patch.yml` | 把插件插入 DSH 插件树；必须位于仓库根目录 |
| `package.json` | bundle/client 声明、exports、`files`、版本、`engines.dsh`、运行时依赖（`js-yaml`、`zod`） |
| `test-synthetic.mjs` | 合成会话与 surface/compaction 不变量、便签存储/选中/fork/写工具/chunk 交接测试；自带恢复规则复刻 |
| `test-real.mjs` | 用本机真实 DSH 模块加载插件并校验真实撤销/恢复路径、真实 Session 的笔记注入与写入 |
| `locale/zh.json`、`locale/en.json` | 插件元数据 |
| `README.md` | 用户文档 |
| `MAINTENANCE.md` | 本文件 |

当前 DSH profile 用 `link:` 把本仓库接到 `desktop` profile（目录 `C:\Users\YJC\.dsh\profiles\desktop`）；仓库本身没有构建步骤，但运行时依赖 `js-yaml` / `zod` 已声明在 `package.json` 并由 `package-lock.json` 锁定（发布/安装时需确保依赖已安装）。前端拆到独立 `frontend/`，便签 Host 在 `notes/`，不要把它们重新塞回 `index.js` / `frontend/client.js`。

## 2. 本地加载与改动生效

1. 修改源文件后先做语法检查和两套测试（见下一节）。
2. **改 Host**（`index.js`、`package.json`、`cordis.patch.yml` 等）：在 DSH 中重启进程；Host 只在启动时加载。
3. **只改 Client**（`frontend/client.js` / `frontend/client.notes.js`）：刷新页面通常即可；如果仍看到旧面板/旧按钮，重启 DSH。`frontend/client.js` 是唯一 `./client` 入口，`frontend/client.notes.js` 必须留在同目录并保持 chunk 名字 `client.notes.js`（DSH 只从入口所在目录提供 `client.<name>.js`）。
4. 用 `/trim_context {"action":"build"}` 或面板头部徽章确认加载到的是预期的 Host 构建号（当前应为 `全量 · b32-summary-030`）。
5. 开关状态（含模型写便签）存在会话自己的 `command/run` 里；新开、fork 的会话不会继承父会话授权。调试「模型工具不可见」时，确认看的是同一个会话且开关不是「关」。**便签选中集合相反**：它按会话从完整日志（含 fork 继承前缀）读取，fork 会继承；改 `notes/selection.js` 时不要把这两套语义混在一起。
6. 便签文件夹路径存 `$DSH_HOME/data/dsh-context-trimmer/state.json`；测试或本地隔离必须把 `DSH_HOME` 指向临时目录，别让自动化测试读写用户的真实便签。

> Windows 上编辑含中文的 Markdown/源码时请保持 UTF-8。不要用 PowerShell 文本重定向（`>`、`Out-File` 等）做中文内容的往返覆盖，本机曾因此把 README 写成乱码。

## 3. 必跑测试

在仓库根目录执行：

```powershell
node --check index.js
node --check notes/markdown.js
node --check notes/store.js
node --check notes/selection.js
node --check notes/host.js
node --check frontend/client.js
node --check frontend/client.notes.js
node test-synthetic.mjs
```

真实模块测试需要 DSH 的 Electron 运行时和 asar 内的模块目录：

```powershell
$env:ELECTRON_RUN_AS_NODE = '1'
$env:DSH_MODULES = 'D:\DSH\resources\app.asar\dsh\node_modules'
& 'D:\DSH\DeepSeek Harness.exe' .\test-real.mjs
```

当前期望输出为 `103/103 passed` 与 `13/13 passed`。`npm test` 只会用普通 `node` 跑两条命令；`test-real.mjs` 找不到本机 DSH 模块时会打印 `SKIP` 并退出 0，**不能把 `npm test` 全绿当成真实模块测试已通过**。便签测试会自行创建临时 `DSH_HOME`/文件夹，不接触用户数据。

可选：`TRIMMER_LOG=<session.v4.jsonl.zstd> npm test` 可额外回放一份真实会话并执行一次修剪。

- `test-synthetic.mjs` 证明插件自身逻辑自洽、写入前后不变量成立，但不能证明写入当前 DSH 合法。
- `test-real.mjs` 用安装的 DSH 模块证明真实注册、真实 `Session` 写入和真实的 v4 restore 接受。DSH 升级后必须重跑这一套。
- 新增或调整行为时同步补测试；用例数变化后更新 README 的描述，避免文档和输出脱节。

### 重启后的最小人工冒烟

1. Host 构建号正确。
2. 面板能打开，三档开关齐全；三档只在 `关 → 需确认 → 直接` 间循环。
3. 打开一个模型工具的「需确认」，让模型提出一次操作，确认输入区出现卡片；点取消不写入，再测确认写入。
4. 「压缩建议…」输入 `x-y` 后发送，模型收到普通用户消息并回复摘要建议；这个按钮本身不应写会话。
5. 做真实写入后，列表行状态和后续轮次号正常，日志里出现本插件的 `trimmer.mode`（`trim` / `remove` / `compress`）。
6. **便签视觉基线**：左侧栏「便签」入口打开「拾贴 Memoir」独立页面，应看到暖色点阵画布、悬浮玻璃顶栏（品牌、便签板/垃圾桶、全局搜索、文件夹、已完成计数、主题切换、新建）、280px × 280px 的莫兰迪色便签卡（顶部 6 色圆点、展开/置顶/删除、底部待办↔已完成滑动胶囊）、右侧已完成「归档侧栏」；无论正文是一行还是多行，便签卡必须保持同样大小，状态栏贴底，内容在卡片内截断。便签**不能拖动**，位置/角度不保存，但保留参考稿的卡片外观。与 `UI/便签参设计参考.html` 对照；`frontend/client.notes.js` 内嵌并作用域隔离了参考稿 CSS（`.ctr-notes-root`），不要漏掉或让全局样式泄漏到 DSH。
7. **文件夹与存储**：首次打开自动弹出文件夹设置（主题化纸感弹窗，非浏览器原生 prompt）；未指定时不能新建/编辑。选择一个临时文件夹后可新建便签（默认待办、空标题进入居中编辑器），文件确实以 `.md` 落在该文件夹；空标题文件为 `note--<id>.md`，首次保存有效标题后应改名为 `标题--<id>.md`，已命名便签后续改标题不改名；目标文件已存在时应拒绝且不覆盖。未管理的 `.md` 不受影响。
8. **编辑与同步**：点击便签卡打开居中主题色弹窗；右上角「阅读 / 编辑」可切换：阅读模式用共享 `MarkdownText` 渲染 Markdown（不显示 `##`/`**` 等标记、无标题/正文/标签编辑控件），编辑模式显示原始 Markdown 并保持自动保存（约 420ms 防抖）与底部「改动实时保存」。新建空便签默认编辑，已有内容默认阅读。点击弹窗外部不关闭编辑弹窗，右上角关闭按钮/底部「完成并关闭」/ESC 仍可关闭；文件夹设置与彻底删除确认仍可点外部关闭。顶栏 6 色色点、置顶、卡片内清单勾选、底部状态开关（点击任意位置或左右拖动）都要验证；置顶只作用于待办便签板：置顶待办排在便签板最前，取消置顶后回到原时间顺序；已完成便签不显示置顶分组、不显示置顶按钮，也不参与置顶排序。状态变化应弹 Toast，点「撤销」能回到原栏。
9. **归档、搜索与主题**：把便签切到已完成后自动进入右侧归档侧栏（侧栏关闭时会自动展开），可按完成日分组、独立搜索高亮、切换最新/最早排序、在紧凑滑块转回待办；已完成归档严格按完成时间排序，置顶字段不参与；归档每次显示 20 条，列表自身滚动且卡片不能被 flex 压缩，底部「加载更多」按 20 条继续追加，直到全部加载；搜索或切换排序会重置到第一页。全局搜索聚焦/输入应出现下拉，覆盖待办与已完成、结果带【待办】/【已完成】标签且可直接「标为完成/转为待办」或点开编辑；⌘/Ctrl+K、Esc、Alt+N 快捷键可用。切到暗夜模式应保留纸感层次；窄容器下顶栏换行、归档栏自动收起。
10. **垃圾桶**：卡片「删除」或弹窗「删除」只移入垃圾桶并保留 `.md`， Toast「撤销」可恢复；顶栏「垃圾桶」视图以同款卡片展示并带「恢复 / 彻底删除」；「彻底删除」先弹主题化二次确认，确认后对应 `.md` 才消失；未管理的 `.md` 不受影响。
11. **便签注入**：会话右侧栏「便签注入」选 1–5 个便签，`N/5` 正确，刷新/下一次模型请求后仍然选中；搜索框默认下方不显示便签，聚焦/输入后才出现下拉框：空查询显示最近更新的 10 个，输入关键词后按标题、标签、正文收窄并优先显示更准确的匹配，每项有标题、摘要和「一次注入 / 持久注入」两个按钮（一次注入为蓝色、持久注入为绿色，高度约 30px），已选/垃圾桶便签不出现。**一次注入**应在输入框出现可移除的引用芯片，芯片默认直接显示关闭 × 而不是只在悬停时出现（不发送、不增加 `N/5`，已有草稿保留），发送后展开为包含标题与完整正文的 Markdown 引用块；**持久注入**选中后下拉关闭并清空查询，走原运行时注入逻辑。输入框正在提交/被阻塞时应给出失败提示而不丢草稿。第 6 个无法持久添加；`模型便签` 按钮按 `关 → 需确认 → 直接 → 关` 循环；`write_note` 在需确认档弹「确认写便签」卡片、取消不写、确认写文件。fork 当前会话后，子会话应继承注入选中，但模型写便签开关从关开始。垃圾桶中的已选便签不参与注入；恢复后若仍在当前会话选中集合中则恢复注入。
12. **自动验收补充**：仓库内 `test-synthetic.mjs` / `test-real.mjs` 之外，可在临时目录用真实 Chromium（Playwright headless）加载 `frontend/client.notes.js` 与真实 `NotesStore` 做页面截图/交互冒烟；至少覆盖亮/暗色、便签板、编辑弹窗、垃圾桶、文件夹弹窗、全局搜索、归档栏、指针点击/拖动状态开关。`node --check` 之外，重新嵌入/修改参考 CSS 后要确认真实浏览器无 pageerror 且截图层级与参考稿一致。

演示时尽量不要在真实会话里使用「直接」档；`ask` 档足以覆盖确认卡片路径。

## 4. 改代码时不能破坏的约束

- **坐标只用表面下标**：范围从 `session.surface.nodes` 计算，只在两端换回 `seq`；`shadowedSeqs` 是切片。
- **一次事务四事件原子批**：`compaction/start → summary → checkpoint → end` 必须在一次 `session.append([...])` 里；任一成员被拒都不能留下半截日志。
- **`compaction/start.turn` 是写入时打开轮的归属**，不是被修剪的轮次；空闲时是 `null`。
- **外部 `compact-checkpoint` 是边界**：不能被并进下一轮、不能再次压缩；压缩后的范围行是惰性行。
- **修剪不能拆散 `tool-call` / `tool/result`**；进行中的轮次、仍有未返回工具调用的轮次、跨提问的扩张都要拒绝。
- **模型工具的可见性是 0.3 的 per-agent 掩码**：`tools.register(tool)` 只注册一次，`agent.ctx.tools.restrict({ deny: [...] })` 负责隐藏；`agent/created`、`agent/disposed` 与 `set_tool` 命令触发重算。重算必须先撤旧掩码再挂新掩码，避免 deny 交集叠加。
- **模式复查留在 execute 中**：防止开关翻转前已发出的调用绕过权限。
- **模型保留窗口只看表面轮次标签**：`lastTurnLabel` 不能混入 `openTurnNumber`（agent loop 的计数可以远大于表面轮次号；混用会让最近 2 轮保护失效，已有回归测试覆盖）。
- **压缩规则**：`from`、`to` 是轮次标签端点；检查点正文 = 代码生成的范围前缀 + 模型/用户摘要；摘要必须非空、≤ 4000 字且最终替换内容严格短于原文。模型写入时 `summary.trimmer` 记录 `labelEnd`、`endUserSeq` 等字段，后续轮次标签保持不变。
- **0.3 API 差异**：`Session` 从 `dsh-session-store` 取得，测试用 `Session.fromData(...)`；真实注册测试还会断言工具 schema 能通过 `assertSupportedJsonSchema` / `projectToolSchema`。
- **面板、模型、`list_json` 共用一套行数据**：改了行字段要同时改 `describeTurns`、客户端渲染和测试。`list_json` 故意不含对话正文；压缩行只携带结构性 `checkpointSeq`，完整摘要按需通过只读的 `compressed_summary` action 读取。
- **便签阅读模式**：`client.notes.modals.js` 从 `@deepseek-ai/dsh-client-ui-primitives/client` 取 `MarkdownText` / `MarkdownDelegateProvider`，该外部依赖必须在 `package.json` 的 `dsh.client.external` 声明；渲染时传 `omitHtml: true` 并通过代理打开外部链接。导入失败时回退为纯文本 `<pre>`，不能改用 `innerHTML` 渲染便签。
- **压缩摘要展开**：当前窗口内的检查点直接使用本地事件正文；窗口外旧行按 `checkpointSeq` 向 Host 读取并缓存。展开不改变模型上下文，不提供修剪/删除/再次压缩；检查点校验必须依据 `source.kind` 与结构化 `trimmer.mode === 'compress'`，不能靠正文前缀判断。
- **「压缩建议…」只发普通用户消息**：通过 Client 会话服务 `session.prompt([...], 'queue')` 发给模型，不会直接写压缩事务。旧的手选起止轮次 + 手填摘要面板流程已移除；手动写入仍可用 `/trim_context` 命令。
- **`strip_injected` 是面板专属**：模型工具不暴露它；持久注入清除前需要确认。
- **便签 Markdown 是唯一内容事实源**：不要新增便签 JSON 数据库；全局 `state.json` 只保存文件夹等设置。软删除/恢复只改 frontmatter 的 `trashed`/`trashedAt`，彻底删除才 `unlink` 对应 `.md`；只处理带 `dsh_note: 1` 的受管文件。
- **便签选中按会话独立、fork 继承**：选中通过 `set_notes` 写入 `command/run`，projection/fallback 读取完整日志（包含继承前缀）；模型写便签开关用 `ownEvents()`，不继承。写工具只有新建/更新，没有删除/恢复/彻底删除动作，也不能修改选中或文件夹。
- **便签运行时上下文必须同步**：`systemPrompt.context` 的 `text` 只能读内存缓存；文件 IO 走异步串行队列与 watcher/refresh。使用 `required: true` + `interpolate: false`，避免便签里的 `{{…}}` 被当作提示词变量。
- **便签前端模块化 chunk 族**：修剪器入口 `frontend/client.js` 只 `require('./client.notes.js')` 并挂 `registerNotesUi` / `NotesInjectSection`；便签根 chunk `frontend/client.notes.js` 只保留依赖表、`NotesIcon` 与 slot 注册。样式在 `client.notes.styles.js`（不要重新把 CSS 塞回逻辑文件或恢复运行时 scoping 解析器）；状态/IO 在 `client.notes.data.js`；渲染在 `cards/modals/page/inject`；公共纯函数在 `shared`、共享控件在 `ui`。所有 chunk 必须以 `client.notes.<name>.js` 命名、同目录放置、注册 `chunk:'client.notes.<name>.js'` 并在 `deps` 中声明直接依赖；DSH 只允许 `./client.<name>.js` 形式的包内依赖。

## 5. 更新插件版本

1. 按改动范围定版本号（当前是 `2.11.2`；功能加 `minor`，修复加 `patch`，破坏性变更加 `major`）。
2. 改 `package.json` 的 `version`。
3. 如果改了 Host 行为、命令输出或客户端依赖的字段，上调 `index.js` 的 `HOST_BUILD`，并同步更新 `README.md` 的版本、构建号和排查表里的 build 示例。
4. 更新 README 中受影响的按钮说明、测试用例数、限制清单；不要留下旧按钮旧行为。
5. 新增运行时文件时，同时检查 `package.json` 的 `files`（以及必要的 `exports`）；否则安装包和 GitHub 源码加载都可能缺文件。
6. 跑完第 3 节的两套测试和重启人工冒烟。
7. 提交并推送 `main`；提交信息首行用中文「动词 + 对象」。如需发 GitHub Release，写清版本和适配的 DSH 版本；如附带预构建包，再更新市场条目的 `tarball` 字段。

## 6. DSH 升级时

- 先升级本机 DSH，再跑两套测试；真实模块测试失败时优先看 DSH 包导出的 API 有没有变（典型位置：`tools.register`、`agent.ctx.tools.restrict`、`Session.fromData`、`dsh-session-format-v3-to-v4` 的恢复规则）。
- `engines.dsh` 必须覆盖正在运行的版本：预发布线用 `>=0.3.0-rc.1` 这种写法；`>=0.3.0` 在 semver 下**不匹配** `0.3.0-rc.1`。出现新预发布线（如 `0.4.0-rc.1`）时按实际兼容范围上调，不要直接去掉预发布标记。
- 每次升级后上调（或确认）`HOST_BUILD`，更新 README 的实测版本、构建号和相关 API 说明。
- 人工确认：重启后构建号正确；新会话中工具开关掩码生效（开/关后下一次模型请求的 `request/header` 工具列表中相应工具出现/消失）；确认卡片仍能弹出；真实写入后会话仍可恢复。
- 若 DSH 删除或改了 `{ when }` 之类的注册选项，按第 4 节的掩码方案处理，不要把工具无条件注册后只靠 `execute` 拒绝。

## 7. DSH 插件市场（awesome-dsh-plugin / dsh-market）

**唯一收录路径**是向 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 提 PR；`dsh-market` 只读取它的 catalog，不接收插件条目的 PR。

### 已做的第一次投稿

- 仓库 topic：`dsh-plugin`（已确认添加）。
- Fork：`kokodayyyo/awesome-dsh-plugin`。
- 分支：`add-kokodayyyo-dsh-context-trimmer`。
- 条目文件：`data/plugins/kokodayyyo__dsh-context-trimmer.yml`，仅新增该文件，未改生成的 README。
- 收录 PR：[#24898](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/24898)。截至本文件编写时 PR open、可合并，CI `check` 仍在排队；最终状态看 GitHub 页面。

当前条目内容（供以后修改对照）：

```yaml
url: https://github.com/kokodayyyo/dsh-context-trimmer
name: kokodayyyo/dsh-context-trimmer
category: session
description:
  en: 'Per-turn context editing for DSH sessions: remove intermediate tool calls from a turn, delete whole question-answer turns, or replace a contiguous range of turns with a summary. Optional model tools for the same actions are gated by per-session switches and can require user confirmation before writing.'
  zh: '为 DSH 会话按轮次修剪模型可见的上下文：可移除某一轮中间的工具调用、删除整轮问答，或把连续若干轮替换为一段摘要。对应的模型工具可分别开启，开关按会话生效，并支持写入前弹出确认卡片。'
```

### 提交与维护规则

- `name` 字段必须保持 `owner/repo`（这里是 `kokodayyyo/dsh-context-trimmer`）。**中文名不能放进 `name`**；当前中文名「会话上下文裁剪器」在 `locale/zh.json` 的 `meta.title`，也可以出现在 README / `description.zh`。`icon.svg` 不能作为市场 `icon`（市场只要 GitHub 托管的 PNG/JPG/JPEG/WebP）。
- 新投稿必须满足：仓库 `package.json` 声明 `dsh.bundle` 并在根目录有匹配的 `cordis.patch.yml`；仓库创建满 1 天；公开且有真实可运行代码；GitHub topic 加 `dsh-plugin`。目录列表 PR 只改自己的 `data/plugins/<owner>__<repo>.yml`，**不要手改 README**，每个 PR 最多 3 条。
- 普通代码更新不需要重新提目录 PR；市场条目会跟随仓库。只有改条目字段（描述、分类、`icon`、`tarball`）时才更新该 YAML，并确保只改自己的条目。
- **当前没有 npm 包，也没有 GitHub Release 附件**：包名是 `@local/...` 且 `private: true`，市场会回退到 GitHub 源码安装（`dsh plugin --profile web add github:kokodayyyo/dsh-context-trimmer`）。收录不受影响；若要发布 npm，需要改成公开包名、去掉 `private`、补 `repository`，确认 registry 的 `latest` 和 tarball 可下载；也可以把版本化 `.tgz` 挂到 GitHub Release，在条目里加 `tarball: https://github.com/kokodayyyo/dsh-context-trimmer/releases/download/<tag>/<file>.tgz`。
- 可选增强：把 GitHub 托管的位图放到 `assets/icon-180.png` 并在条目加 `icon:`；在仓库根放 `screenshots.json`（1–8 张图片路径）控制市场截图；补 GitHub 仓库描述 / license。
- 投稿 CI 失败时，在同一 fork 分支推修复后重跑即可；不要另开 PR，也不要手动改生成的两个 README。PR 合并后 workflow 自动重建 catalog；dsh-market 读取同一份清单，通常数小时到一天内可见。

## 8. 发布前检查清单

- [ ] `git status` 清楚，确认只包含本次改动
- [ ] `node --check`、合成测试、真实模块测试全部通过
- [ ] `package.json` 版本、`HOST_BUILD`、README 版本 / 构建号 / 用例数已同步
- [ ] 新增运行时文件已加入 `files` / `exports`
- [ ] 重启 DSH 做最小冒烟，构建号与开关行为正常
- [ ] 没有在真实会话里误用「直接」档做演示
- [ ] 需要时更新市场条目的 `icon` / `screenshots.json` / `tarball` / 描述
- [ ] 提交并推送 `main`；需要时创建 GitHub Release

## 9. 排查入口

先看 [README.md](README.md) 的「排查」表，再按下面的方向定位：

- **面板显示 `本地` / `窗口内`，或构建号不是当前值**：Host 半部分没加载或版本不一致；重启 DSH，确认 `/trim_context {"action":"build"}` 与面板一致。
- **模型看不到某个工具**：该工具开关为「关」、不是当前会话、或是 fork（fork 从关开始）；「下一次模型请求生效」。`request/header` 的工具列表可以核对是否真的下发了工具。
- **模型工具能调但面板开关不显示**：Host/Client 版本不一致，看 `list_json` 是否包含 `deleteTool` / `compressTool`。
- **确认卡片没出现**：开关不在 `ask` 档、没有客户端接收提问，或调用发生在子代理里；子代理只能用「直接」档或改用面板。
- **压缩建议按钮没反应/没发送**：先看面板的错误提示；它依赖 Client 的 `sessions` 服务。它不会直接写入，写入仍看模型是否调用 `compress_turns` 且用户是否在卡片上确认。
- **写入后表面没变**：查看 Host 拒绝原因；确认没有未闭合的 compaction 事务。旧版本留下的 `trim_context` 事务可用 `/trim_context {"action":"repair"}` 收尾。
- **市场 PR 的 CI 长期 queued**：首次向该仓库投稿时 GitHub 可能要求维护者批准 workflow；等维护者批准/审核，不要反复重开 PR。
