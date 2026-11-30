# Runtime 公共契约

[简体中文](CONTRACTS.md) | [English](CONTRACTS.en.md)

本文是 Core、Worker、Executor 和 Packager 的接口与行为语义权威。协议初始版本为 `1`，K1 已落地类型、JSON Schema 与 fixtures，K2 已实现项目与 Planning 读取；其余目标语义的完成状态见看板。选择理由与来源见 [公共契约决策](decisions/runtime-contracts.md)，跨任务状态见 [Dashboard](plan/Dashboard.md)。

## 1. 通用数据规则

- 所有持久记录和跨进程结构都有 `schemaVersion`；MVP 接受精确值 `1`，未知版本 fail closed，不推测兼容性。
- `runId` 为随机生成、在状态根下唯一的 `[a-z0-9][a-z0-9-]{0,63}`；Task ID 为 `[A-Za-z][A-Za-z0-9._-]{0,63}`。ID 大小写敏感，文件名必须匹配。
- attempt 从 1 开始，针对同一 Run / Task 单调递增；attemptId 为 `<task-id>-<attempt>`。每次实际启动使用新的 requestId，结果必须匹配四元组 `runId/taskId/attempt/requestId`。
- revision 为非负安全整数，单次持久 CAS 成功只加 1；时间使用 UTC RFC 3339。SHA-256 保存为小写 64 位 hex，Git object id 由 Git 实际解析，不能假定只支持 SHA-1。
- 持久的项目路径采用仓库相对 POSIX 路径。禁止空路径、绝对路径、`..`、NUL、大小写别名冲突和通过 symlink 逃逸。内存的 repoRoot/docsRoot 使用 realpath；linked worktree 必须绑定各自的 private Git dir。
- 私有日志和结果引用使用 Run 目录相对路径，并附摘要；它们不能当作项目变更路径。未知字段默认拒绝；需要新扩展时升级 schema 或在已声明的 namespaced 扩展字段中定义。
- 文档摘要、Worker 自报 changedFiles 和宿主退出码不是独立验证证据。只有身份、内容与信任边界均满足下述规定的记录才能推进 Run。

HostEnvironment 提供 repoRoot / privateGitDir、os / architecture、Node / Git 版本、宿主可执行入口、目标宿主版本和非敏感配置摘要；不包含 credential 值或整个 process.env。AdapterDoctorResult 包含 available、targetVersion、observedVersion、检查项列表、缺失前置条件与证据引用。PlatformAdapter / TaskExecutor / PluginPackager 的 id 由 Registry 保证唯一，HostEnvironment 不包含模型选择策略。

## 2. Planning 读取协议

### 文档发现

遵循上游 docs root 规则：用户显式值优先，其次看已有治理或活跃计划归属，只有 doc 或 docs 时使用该根，两者冲突且不能证明唯一归属时拒绝。Reader 不自动创建文档树。Dashboard 是唯一活跃索引，TaskDetails 若存在只允许兼容跳转，不作为第二索引。

治理文档可以链接到仓库文件内的中文章节。发现文档根时，仅解析链接的文件部分，并检查大小写和仓库边界。如果只有一个根有活动看板，另一个根仅被引用来存放既有 `GIT_WORKFLOW.md` 或 `audit/Report.md`，沿用看板所在根并保留专业文档路径。两个根都有独立治理依据、无法区分时，使用 `--docs-root` 指定项目确认的根。任务文件和验证输入仍按完整路径校验。

自动执行要求项目已有有效 HEAD、AGENTS.md、HARNESS.md 和可解析的权威验证入口。doctor 可在缺项项目只读运行并报告 `UNBORN_HEAD` / `PROJECT_CONTRACT_MISSING`；人工完成 R0、V0 不受 Runtime 尚未建立的执行门禁限制。

### 支持的 Markdown 子集

1. 在代码块外识别一个 `当前工作顺序` 和一个 `活跃任务` 二级标题；标题可有 `1.` 形式数字前缀。其他同名权威段落、HTML 隐藏内容或嵌套表格不接受。
2. 工作顺序是顶层有序列表。每项以指向 `tasks/<Task-ID>.md` 的 Markdown 链接开始，链接文字包含同一 Task ID；序号连续且 ID 不重复。段落说明不形成任务。
3. 活跃表按六个表头定位字段：`任务`、`优先级`、`状态`、`依赖`、`下一步 / 阻塞`、`详情`。其中 `下一步 / 阻塞` 是一个单元格。不能靠列号或全文件正则猜测。
4. `任务` 单元格格式为 `ID — 名称`，允许对整项加粗；`详情` 恰有一个指向同 ID 活跃执行包的仓库内链接。`状态` 只接受上游的五个完整状态值。活跃表不得保留已完成行。
5. `依赖` 为 `无`，或以顿号分隔的 Task ID / Task 链接；链接可指向活跃包或明确归档。禁止“完成某阶段后”等自然语言条件作为可自动解析的依赖。ID 自依赖、环、重复或无法解析时拒绝。
6. `下一步 / 阻塞` 只有精确 `无` 或以 `无；` 开头的单元格表示无阻塞；后者分号后的文字是操作说明。其他非空内容全部保守视为阻塞原因，空白视为不完整输入。Runtime 不从“已解除”“正常”等词推断无阻塞。
7. 链接必须是相对路径、无 URL / query / fragment，解析并检查真实目标和路径 containment；Markdown 里的强调不改变身份。解析器应使用 Markdown 结构处理转义管道和代码块，不能用简单 split 解析整篇文档。

这个子集不要求改写上游 Planning Skill。Runtime 不兼容其他布局时返回 `UNSUPPORTED_PLAN_FORMAT` 和具体位置，交由项目按需调整。当前开发看板含有尚未解除的 G 编号，这些实施任务本就不能自动领取。

### 自动执行 Task 的冻结声明

Codex 包内 `dhr run` 在已选中的 Task 执行包内读取一个 `## Runtime 配置` 二级标题和唯一的 `dhr-runtime` JSON 代码块。普通 Planning 读取不依赖这段配置；只有自动派发需要它。示例中的 `test` 必须同时是原始 `HARNESS.md` 已确认命令的“用途”，对应的命令文本还必须作为行内代码出现在本 Task 的“验证证据”章节：

```json
{
  "schemaVersion": 1,
  "scope": {
    "files": ["src/feature.ts", "tests/feature.test.mjs"],
    "directories": [],
    "archivePath": "docs/plan/archive/M1/A.md"
  },
  "verification": {
    "sources": ["package.json", "pnpm-lock.yaml"],
    "commands": [{ "id": "test", "purpose": "test", "criteria": [1, 2], "writableArtifacts": [] }],
    "manual": []
  }
}
```

`scope.files` 和 `scope.directories` 必须精确等于“影响文件”列表里的仓库相对代码路径；目录在列表中以 `/` 结尾，在 JSON 中不带尾斜线。配置不能暗中扩大范围。`archivePath` 指向同一 docs root 的一个里程碑下的下一次关闭快照，首次为 `<Task-ID>.md`，后续为 `<Task-ID>.closure-N.md`。同目录 `README.md` 必须已存在，目标归档尚不存在。`criteria` 是“验收标准”复选框从 1 开始的序号，每项必须被至少一个验证项覆盖。`verification.sources` 列出验证所需且不会被本 Task 修改的额外输入；Core 自动加入原始 `HARNESS.md` 和当前 Task，冻结这些文件的字节摘要。会由 Worker 修改的候选文件不能列为冻结源。`writableArtifacts` 仅用于受控验证进程的明确产物，不授予 Worker 写入范围。人工项虽可声明，但当前 Codex 包没有可信人工确认通道，因而在派发前拒绝该 Task。缺字段、额外字段、路径或命令不一致均失败；不会执行项目提供的 JS 配置。

### 依赖完成证据

- 若同 ID 仍在活跃表，任何旧归档都不算该依赖已完成，包括重开任务。
- 不在活跃表的依赖按 ID 查询 `archive/*/README.md` 索引；只读相关索引行和匹配快照，不加载所有历史任务正文。
- 一个有效归档索引行必须有精确 ID、完成日期、非空验收摘要和存在的归档 Task 链接；正文要有完成验收结果和验证证据引用。证据缺失或多个归档无法确定最新闭合记录时拒绝。
- 新的 Task ID 须避开 `README` 和以 `.closure-<数字>` 结尾的名称（忽略大小写），以免首次归档与索引或其他任务的关闭记录重名。同一 ID 在整个计划内连续计数。首次使用 `ID.md`，后续使用 `ID.closure-N.md`（N 从 2 开始）。例如 `M2/K1.closure-2.md` 的索引行与正文都链接 `../M1/K1.md`。关闭号重复、跳号、日期倒退或前次链接缺失时，诊断指出需要核对的文件。
- 这表示项目已归档的完成声明及其可追溯依据，并非 Runtime 重新执行所有历史验收。相关索引和快照哈希纳入本次选择快照，防止依赖证据在启动前后漂移。
- 新 Run 的 DISCOVERY 还必须检查本 worktree 旧 Run 的未解决 pendingOperation。某份归档若来自尚未被 Core 接受的 lifecycle delta，不能因新建 Run 就变成历史完成证据；在 §6 的显式对齐完成前，整个 worktree 拒绝新的执行 Run。

### 任务资格和选择

`--task`、`--next`、`--all-ready` 互斥，且共用：存在于工作顺序、精确 `🟢 待执行`、唯一执行包、所有依赖完成、无 blocker、执行上下文完整。explicit 不绕过门禁。不按优先级排序。

next / all-ready 按权威顺序找第一个满足资格的任务；较早但尚未 ready 的任务不被启动。这里的筛选不等于跳过本次执行得到 blocked 的任务：一旦 execute 返回非 completed，整个 Run 立即停止。

`--task` 完成指定任务后结束；`--next` 接受一个任务后结束；`--all-ready` 每次接受后重读计划继续选取。没有候选且工作顺序为空时为 `COMPLETED`（当前队列耗尽，不代表远期 backlog 完成）；工作顺序非空但均不可执行时为 `BLOCKED`。缺陷计划为 `FAILED`，不能伪装为队列耗尽。Run 摘要记录 `queueExhausted`、`singleTaskFinished` 或具体停止原因。

## 3. 执行请求、结果和能力

### TaskExecutionRequest

| 字段 | 语义 |
|---|---|
| schemaVersion、coreProtocolVersion | 均为 1 |
| runId、taskId、attempt、requestId | 本次执行唯一身份 |
| repoRoot、docsRoot、dashboardPath、taskPath | 本次已验证的内存绝对路径；持久化时转换为仓库相对引用 |
| snapshotRef、snapshotHash | Core 写入的执行前快照引用与摘要 |
| scope | 确切允许的文件 / 目录前缀及允许的 Planning 单任务差异；不得由 Worker 自行扩大 |
| authorization | 从 Run 授权缩窄后的 Worker 授权，commit=deny，其他外部动作=false |
| verificationPlan | 从 Task acceptance 与 HARNESS 确认的命令及人工验收需求，含文件哈希 |
| protocolSource | 锁定上游版本、commit、所用文件哈希 |
| env | 显式允许传入的环境变量；四个 DEV_HARNESS 标记由 Core 覆盖注入 |

请求不能把父 Conversation、完整源码或完整日志作为后续任务上下文。平台 credential 由 Adapter 经宿主安全机制提供，不写入 request、run.json 或原始环境快照。env 中四个标记为 `DEV_HARNESS_WORKER=1`、RUN_ID、TASK_ID、ADAPTER，完整名称均带 `DEV_HARNESS_` 前缀。

### TaskExecutionResult

| 字段 | 语义 |
|---|---|
| schemaVersion、runId、taskId、attempt、requestId、snapshotHash | 绑定本次请求，任一不符即拒绝 |
| outcome | completed / blocked / failed / partial；Worker completed 是待 Core 接受的声明 |
| summary、reason | 紧凑结论；非 completed 必须给 reason |
| verification | Worker 已实际取得的 VerificationEvidence 声明列表；仅有提案工具的宿主可对 completed 候选返回空列表，Core 独立补齐全部必需验收项。非空时必须完整覆盖计划，不接受部分声明 |
| changedFiles | Worker 声明的变更集，用于与实际快照比较，不能充当授权白名单 |
| closure | 当前任务归档路径、索引与 Dashboard 变更说明及摘要；completed 必须提供 |
| commitIntent | 可选提交信息与精确文件集合，依据项目 Git Workflow 生成；不是授权 |
| needsPlanning | 为 true 时禁止接受 completed |
| rawResultRef | 可选私有原始输出引用，必须位于当前 Run 并有摘要 |
| commitSha | Worker 结果中必须缺省；仅 Core 在提交后生成的已接受结果可包含 |

VerificationEvidence 必须包含 `id`、`kind`（command/manual）、验收条目关联、请求身份、验证前后 snapshotHash、时间、结果与证据引用。command 类型包含 argv、仓库内 cwd、exitCode、stdout/stderr 私有引用和内容摘要；manual 类型包含明确验收者与持久确认记录。Worker 自写日志只能作为声明，不能成为 trusted command 记录。`TaskExecutionResult` 的 completed 只是完成候选，可不携带 Worker 验证声明；`AcceptedTaskExecutionResult` 仍必须有 Core 独立生成的通过证据与验收引用，且每项必需检查在接受前均已覆盖。

Core 使用受控验证进程执行 HARNESS / Task 的必需命令并生成可信证据；人工验收项没有用户确认时为 blocked。验证可写哪些构建产物必须预先声明；源码、计划、原有 dirty 文件、index 或 HEAD 在验证阶段被改变均拒绝。不能简单忽略整个 .gitignore 范围。

受控验证进程及其所有后代不得提交、执行外部动作或获取不需要的凭据。Core 启动的代码同样受授权约束；固定 argv 不是脚本内部行为的保证。平台无法强制执行该边界时停止自动验证，不把不受控运行输出标为可信。

### ExecutorCapabilities

保留设计中的 available、freshSession、structuredOutput、nonInteractive、cancellation、resumeRunWithFreshSession、pluginPackaging、reasons，并增加证据引用、目标宿主版本以及可强制执行权限边界的 `authorizationEnforced`。自动运行要求前六个执行能力及 authorizationEnforced 全部成立；packaging 单独判断。

freshSession 必须由宿主可验证的 session/thread/process identity 证明，不能用“调用两次”替代。授权边界必须由宿主可验证权限或受控工具桥接强制执行；仅在 prompt 中写禁止命令不满足 authorizationEnforced。探测无法证明时只保留人工 Skill / 打包能力，禁止静默降级到不受控 Executor。

原始日志落盘，向父上下文只返回 runId、taskId、status、summary、verification summary、commitSha、nextTask、logRef。取消要终止并等待子进程 / 句柄静止后才能重验证，不能先释放锁再等待仍可写文件的 Worker。

## 4. 所有权、验证与提交

### 快照与可修改范围

执行前快照包含 canonical repoRoot / privateGitDir、branch、HEAD、完整 index 状态、Dashboard / 当前 Task / 依赖归档、AGENTS / HARNESS / Git Workflow、协议来源、Adapter 配置与所有原有修改内容。每个路径记录 type、mode、raw-content hash 或 symlink 文本、deleted、index blob/mode；包括 untracked，不能只存 git status。

Task Packet 中的“影响文件”可用于产生 scope 候选，但 Core 在 execute 前必须固定具体文件或明确目录前缀，禁止整个仓库、私有状态和 Git 元数据作为通用写入范围。任务需要修改治理或验证契约时必须明确授权该路径，并使验证基线独立于 Worker 的新版本；不能让 Worker 改验收命令后用新命令证明自己通过。

MVP 自动执行不接受本任务将写入的路径已有用户修改，也不接受预先暂存内容；这两类情况在派发前 blocked，留给人工分离。其他原有修改可以保留，但每一路径的内容、类型和 index 必须保持不变。允许路径只是必要条件；实际变化还要与 Worker 声明、受控操作证据和持久检查点一致。

这里的“原有用户修改”以 Run 创建时为界；本 Run 前一任务已通过 Core 验收、纳入 accepted boundary 的修改属于受控继承，不会被误判成用户改动。no-commit 下后续任务可以继续修改该 accepted boundary 中的 Dashboard / 归档索引，仍须保护创建 Run 前的用户内容，并验证任务之间没有外部漂移。

### 单任务执行和收口

1. Core 持锁做 precheck、选择任务、固定 scope / verificationPlan、捕获快照，并持久化 execute intent，之后才派发 Worker。
2. Worker 只做本任务修改与验收。成功候选按锁定的上游 Planning 流程记录证据、迁移执行包、更新归档索引和 Dashboard。失败时停止并如实返回，不能领取其他任务。
3. Worker 结束且宿主静止后，Adapter 固定结果与结束边界；Core 独立核验身份、全部实际变更、原有修改、计划差异，再运行受控验收。
4. Core 只接受当前任务的 lifecycle delta：任务验收记录、归档、索引添加、活跃行和顺序移除、最多五项近期完成摘要。其他任务的状态、优先级、依赖、scope 不能顺便改变；扩大规划必须 needsPlanning 并停止。
5. 所有门禁通过后进入 FINALIZE；无提交模式记录已接受的工作树边界。有提交模式按下一节提交。最后原子更新 run.json 的 accepted boundary / completedTasks 并清除已完成的 pendingOperation，重读 Dashboard。

Core 没有第二套 Planning 写入器。对预先存在的项目完成归档，Reader 按 §2 判断；对本次 Worker 的归档，必须同时满足本节独立验证才计入本次 Run 完成。

### 提交与外部动作

RunAuthorization 为 commit=deny 或 task，push / pullRequest / tag / release / deploy 均为 false。默认 `--no-commit`；`--commit-each` 必须有本次明确授权。两标志冲突即错误。授权绑定 Run，不因 resume、配置变化或 Worker 输出扩张。

Worker 权限始终缩窄为不能提交。Core 的 Git 桥接读取已冻结的项目 Git Workflow、接受的 commitIntent 和独立验证结论，精确逐个 `git add -- <file>`，比较实际暂存集合，再提交。范围必须包括获准的本任务代码、验收与收口文件，排除原有用户修改。提交格式以项目规范为准，Runtime 不为项目补默认分支或 message 策略。

Codex 包的可信 Git 策略当前只解释已冻结 `GIT_WORKFLOW.md` 中 `dev-harness-git-workflow` 默认的中文 Conventional Commits 提交规范。Core 向 Worker 提供 Run 层提交候选标记和原始 Workflow 摘要；Worker 仍是 `commit=deny`，仅在完成候选中返回消息、文件集与该摘要。策略先从 Workflow 读取允许的 type，再校验一行 LF 结尾的中文提交标题；Core 的既有 Git 桥接继续核对精确变更集、已接受快照和授权后才提交。不符合这一封闭模板的项目在提交阶段明确拒绝，不能把 Worker 自报消息直接当作 Git 授权。

桥接不执行任意 Worker 提供的 shell 字符串；argv、路径和允许动作由受控实现构造。仓库 hooks 或项目提交机制会改变文件、要求额外外部动作，或权限无法约束时停下，不能静默禁用规则绕过。

Git 桥接只获本次已授权提交所需能力；hooks 及其派生进程不得借用该能力创建额外提交、push、tag、发布或部署，也不得访问不需要的凭据。无法隔离和证明该边界时 commit-each 被阻止，不能以桥接来自 Core 为由绕过 RunAuthorization。

提交后验证真实 Git object、唯一父提交、精确文件集、当前 HEAD、tree 和剩余工作区。Worker 提交、混入文件、额外 HEAD 前进、错误父提交均拒绝。失败时保留现场，不自动 reset、amend、unstage 用户内容或删除提交。

## 5. Run 状态、日志与锁

```text
$(git rev-parse --git-path dev-harness-runtime)/runs/
├── .orchestrator.lock/
└── <run-id>/
    ├── run.json
    ├── attempts/
    │   └── <task-id>-<attempt>/
    │       ├── stdout.log
    │       ├── stderr.log
    │       ├── events.jsonl
    │       └── snapshots/
    ├── results/
    │   └── <task-id>-<attempt>.json
    └── summary.json
```

run.json 是唯一权威状态；锁只表达互斥所有者，不表达 Task 状态；results / snapshots 是按 run.json 引用的证据，summary 是可重建投影。不能寻找“最新 result”来覆盖 run.json。

RunState 包含设计中的 schemaVersion、revision、runId、adapter、status、phase、currentTaskId、currentAttempt、completedTasks、authorization、createdAt、updatedAt，另包含 repo identity、selectionMode、protocolSource、initialUserChangesRef/hash、acceptedSnapshotRef/hash、currentRequestId、resultRefs、stopReason、pendingOperation 和可选 reconciliation 记录。

pendingOperation 保存唯一 operationId、kind（execute/verify/commit）、before 边界摘要、预期身份与范围、可恢复检查点引用；commit intent 还要保存 parent、精确路径、预期 tree 和提交信息摘要。它是 run.json 内的字段，不能再创建可独立推进状态的 journal.json。

### 状态转移

| 当前状态 / 事件 | 新状态 | 条件 |
|---|---|---|
| 新 Run 创建 | CREATED | 授权和 repo identity 已固定 |
| precheck / 执行启动 | RUNNING | 锁和输入验证通过 |
| 遗留 CREATED / RUNNING 的 owner 已终止 | INTERRUPTED | 取得恢复互斥，证明旧 owner 与子进程均静止后，以 CAS 记录中断；活着或身份不明的 owner 不可接管 |
| Worker blocked / 验收需人工 / 无 ready 候选 | BLOCKED | 记录原因和最近可信检查点 |
| Worker partial / 用户取消 / 进程退出 | INTERRUPTED | 保留现场，不把部分成果计为完成 |
| Worker failed / 无效结果 / 违规或数据损坏 | FAILED | 终止自动推进，保留证据 |
| 所选模式的任务完成或队列耗尽 | COMPLETED | 无悬而未决操作，所有完成声明已被接受 |
| BLOCKED / INTERRUPTED 收到 resume | RUNNING | 同一授权、环境和可信边界重验证通过 |

FAILED / COMPLETED 不能 resume；FAILED 的未解决操作须先按 §6 显式对齐，再新建 Run。BLOCKED / INTERRUPTED 若外部修改导致边界变化，也不能自动吸收新基线，需显式对齐后按当前项目新建 Run。resume 不代表恢复 Conversation。

phase 采用 DISCOVERY → SELECT → SNAPSHOT → EXECUTE → REVALIDATE → FINALIZE。非 completed 停在当前 phase，下一任务在已接受 FINALIZE 后回 SELECT。precheck 包含在 DISCOVERY；verify 的可信子操作记录在 REVALIDATE 中，不创造第二套 phase 状态机。

### 原子写与互斥

每个 worktree 的所有 Run 共用一个 `.orchestrator.lock/`。锁元数据含 ownerToken、runId、pid、进程启动身份（可取得时）、adapter、repoRoot、privateGitDir、createdAt。跨进程使用 exclusive create / mkdir；读写 run.json 时核验 ownerToken 与 expectedRevision，写临时同目录文件、flush、原子替换后才返回成功。

进程存活不能只看 PID 或 mtime。只有可证明旧 owner 已终止、其子进程静止且没有并发接管时才允许 stale 回收。回收过程用独立互斥 guard 序列化，所有获取者都须遵守；无法证明 owner、guard 陈旧或平台无法提供等效原语时停止并报告人工处置，不按超时盲删。

MVP 的 crash-safe 含义是进程异常退出不会让半份 JSON 被当成有效状态；更新要么保留旧完整版本，要么出现新完整版本，未知结果停下。支持时执行目录 fsync；不同 OS 对断电持久性的保证必须实测并单独声明，不能宣传统一耐断电事务。revision CAS 防丢更新，不等于跨 Git / 多文件计划的原子事务。

## 6. 崩溃恢复协议

resume 先获取同一 worktree 锁、读取唯一 run.json，校验 schema、授权、repo identity、协议与配置、HEAD / index / 文件实况和证据哈希。对目录外引用、无效 JSON、悬空结果或未知操作一律停止。旧 DSH 状态不进入这个过程。

若磁盘状态仍为 CREATED / RUNNING，先证明旧进程树已停止并按 §5 记录 INTERRUPTED，之后才执行下表；不得对仍在运行的 owner 启动第二个 Worker。

| 崩溃位置 | 可以自动做的事 | 必须停止的情形 |
|---|---|---|
| execute intent 已写，尚未派发 | 当前边界仍等于 before 时新建 attempt 和新 Session | 当前内容已有不能归属的变化 |
| Worker 执行中，包括多文件计划迁移中 | 只有存在可信静止检查点、准确内容摘要和 pending intent 时，才以新 Session 继续当前 Task 的剩余工作 | 只有允许路径清单或自报日志，没有可核实的检查点；不完整归档的内容归属不明 |
| Worker 完成、结果文件写入，run.json 尚未引用 | 在 pending execute 身份和结束边界匹配时，重新校验并显式采纳该候选结果 | 任一身份、hash 或实际边界不符；不从目录时间戳选取结果 |
| 计划收口完成，Core 验证尚未完成 | 保持当前 Task 身份，重跑受控只读验证；不再执行已完成的开发动作 | 验证所需输入已经被外部改变 |
| 验证通过，无提交 FINALIZE 未持久化 | 当前边界仍等于可信验证后边界时补记 accepted 结果 | 验证之后又有变化 |
| commit intent 已写，暂存中断 | 对 Core 已记录的精确 index 中间态继续提交桥接 | 暂存集合或 blob 与 intent 不符，不自行清空 index |
| commit 成功，状态尚未更新 | HEAD 恰为 intent.parent 的一个子提交，tree / 路径 / message 匹配且工作区一致时采纳 commitSha | 多个候选、merge、未知 HEAD 或无 intent；禁止重复提交 |
| accepted 状态已写，摘要未写 | 从 run.json 和被引用证据重建 summary，继续 SELECT 或结束 | 被引用证据损坏或缺失 |

恢复不会启动旧 Conversation。需要继续执行时 requestId 和 attempt 改变、Session 身份改变，并引用已接受的项目与操作证据。一个 Task 正常执行使用一个 Session；恢复同一 Task 可有新的 attempt / Session。

MVP 不承诺任意工具副作用恰好一次。对无法观测或证明的外部副作用，授权门禁先禁止；对本地未知中间态保留现场并停止。失败恢复不能以提高可用性为由放宽漂移检查。

### 人工对齐后的解锁

为避免通过新建 Run 绕过未接受归档，增加显式操作 `dhr reconcile <run-id> --resolution <file>`。它只验证和记录人工对齐，不执行 Task，不写 Planning，不恢复旧 Conversation，也不把失败 Run 改成成功。

resolution 必须含目标 runId / 原 revision、人工确认的当前项目快照摘要、处置说明、相关 Task ID 和证据引用。操作者须先在项目中完成修复或恢复，再明确调用该命令；Worker 环境拒绝调用。Core 持锁核对声明与当前实况、重新检查受影响计划、按现有授权边界核验相关证据。如果保留当前任务的完成归档，还必须重新通过其验收；否则须已恢复为明确的活跃任务。未知归档不能通过一条说明获得完成资格。

通过后在原 run.json 记录 reconciliation（原 pending identity、处置者、当前边界、证据摘要、时间），将该操作标为已对齐；原 status、失败原因和违规历史保留，completedTasks 不追认失败执行。首次承接该对齐基线的新 Run 只能在当前边界匹配时创建，并记录对齐来源及摘要。持锁先在原记录 CAS 预留唯一 successorRunId，再创建该 ID 的 Run；中断后只补建同一 ID，不能重复消费一次对齐。承接 Run 建立后沿其 accepted boundary 和后续正常边界链检查，不再要求未来所有 Run 匹配旧对齐快照。记录不匹配、存在环或重复承接、仍有未解决操作或无法验证时继续阻止执行。此命令是恢复入口的细化，由 K3-R / K4 实现，不是另一套 Planning 修复器。

递归门禁覆盖所有 `dhr run` 模式、resume 和 reconcile；`DEV_HARNESS_WORKER=1` 下全部拒绝。

## 7. Packager 与构建契约

PluginPackager 保持 generate(input)、validate(plugin, input)、pack(plugin, input) 三个接口。输入 `PluginBuildInput` 包含 schemaVersion、platform、releaseVersion、adapterVersion、coreProtocolVersion、protocolSource、skills、runtimeBundle、adapterBundle、metadata、buildTimestamp。skills / bundle 均有相对路径、SHA-256 和来源记录，metadata 至少有 name、displayName、description、author、repository 与许可声明引用。

GeneratedPlugin 包含 platform、adapterVersion、生成根、相对文件清单与 hash、输入摘要。ValidationReport 包含 valid、检查项列表（code、path、message、severity）、输入摘要与证据引用。Artifact 包含 platform、variant、version、coreProtocolVersion、相对 file、mediaType、size、sha256、生成输入摘要；variant 区分 OpenCode npm / local 等多产物。

验证输入不可用、缺字段、路径越界、绝对本机路径、重复 Skill、未完成标记、版本不一致或产物引用缺失时均失败。pack 只接受与验证报告摘要一致的目录，不能在校验后偷偷重新生成。

dist/manifest.json 汇总 releaseVersion、coreProtocolVersion、来源提交、协议来源、Adapter 兼容映射、artifacts；它是产物事实表，不决定运行时能力。能力矩阵仅由带来源的测试 / probe 证据生成，未知能力用 false + reasons，不能用构建成功推断 freshSession。

PlatformAdapter 具有 id、可选 executor、packager、doctor；重复 ID 拒绝。Core 只依赖公共接口，注册新平台不修改 Orchestrator。没有 executor 的平台仍可 build / validate / pack；doctor 必须明确其自动运行不可用。

## 8. CLI 结果与验收实例

CLI 退出码：0 表示请求模式正常结束；2 表示参数或不支持的输入；3 表示 blocked；4 表示执行、结果或验证失败；5 表示漂移 / 所有权 / 授权拒绝；130 表示用户取消。持久原因码比退出码更精确，至少覆盖 PLAN_AMBIGUOUS、DEPENDENCY_UNRESOLVED、NO_READY_TASK、UNBORN_HEAD、CAPABILITY_MISSING、DRIFT_DETECTED、AUTHORIZATION_VIOLATION、INVALID_RESULT、STATE_CORRUPT、LOCK_OWNER_UNKNOWN、PENDING_RECONCILIATION。

以下是 K1–K4 的必需 fixture 语义，不是已经运行的测试：

| 输入 / 事件 | 预期结果 |
|---|---|
| A、B、C 顺序排列，B 依赖 A，C 依赖 B；A 收口并被接受 | 重读后才能选 B；依赖来自 A 的归档证据；三任务各有独立 request / Session |
| explicit 选择仍处于规划中或 blocker 非无的任务 | BLOCKED，零次 execute |
| 工作顺序为空，但远期任务仍存在 | 当前 Run 正常队列耗尽，不宣称整个项目完成 |
| 工作顺序有任务，但依赖未完成 | BLOCKED，不写 completedTasks |
| 状态文本相同但某 dirty 文件内容改变 | DRIFT_DETECTED |
| Worker 返回 completed 且 verification 为部分声明、needsPlanning=true 或未收口 | 拒绝 completed，不提交、不选下一任务；空声明候选仍须由 Core 独立完成全部检查 |
| Worker 在当前任务归档时修改另一个任务优先级 | 拒绝 Planning delta |
| no-commit 时 HEAD 前进或 Worker 返回 commitSha | AUTHORIZATION_VIOLATION |
| 请求身份相同但结果的 attempt / snapshotHash 不同 | INVALID_RESULT |
| Worker partial / cancel，只有部分文件变化而无可信 checkpoint | INTERRUPTED；resume 停止要求人工对齐 |
| Core 被强制结束，磁盘仍为 RUNNING | 先证明原进程树静止，再 CAS 为 INTERRUPTED；不与旧 owner 并行 |
| A 已被 Worker 归档但 Core 验收失败，随后新建 Run 试图执行 B | PENDING_RECONCILIATION，不能把 A 当作历史完成；显式对齐后才重建基线 |
| no-commit 的 A 被接受，B 接着修改 Dashboard | 允许继承本 Run accepted boundary；Run 创建前的用户修改仍须完整保留 |
| 已提交但 run.json 未确认，commit intent 和实际 Git 唯一匹配 | 接受已有提交，不生成重复提交 |
| 旧 DSH schema v5 状态被指定给 resume | 拒绝格式与命名空间，保持原文件字节不变 |

## 9. K1 可执行协议

公共实现入口为 [contracts](../packages/contracts/src/index.ts)。TypeBox 的 Schema 是字段定义来源，TypeScript 类型由 `Static` 推导；[JSON Schema 目录](../packages/contracts/schemas/) 是同源导出，`pnpm schemas:check` 检查逐字节一致。`pnpm schemas:write` 在构建后更新导出。Schema 使用 draft-07；外部校验器须注册下述四种 format，并同时执行关联校验，不能只凭 JSON Schema 宣称完整契约有效。

| 解析名称 | 对应对象与字段定义 |
|---|---|
| `taskExecutionRequest`、`taskExecutionResult`、`acceptedTaskExecutionResult` | [execution.ts](../packages/contracts/src/execution.ts)：请求、Worker 结果、Core 接受记录；Worker 结果禁止 `commitSha`，只有独立接受记录允许该字段 |
| `verificationPlan`、`verificationEvidence`、`executorCapabilities` | 同文件：命令 / 人工检查、执行身份、验收 ID、前后快照和证据；每个 true 能力都需要引用证据 |
| `scope`、`runAuthorization`、`workerAuthorization`、`protocolSource` | [common.ts](../packages/contracts/src/common.ts)：精确文件 / 目录、当前 Task 四个收口路径、Run 授权与固定协议来源 |
| `snapshot`、`runState`、`lockMetadata`、`reconciliationResolution` | [state.ts](../packages/contracts/src/state.ts)：项目内容、Run 唯一状态、锁 owner 元数据、人工对齐输入 |
| `pluginBuildInput`、`generatedPlugin`、`validationReport`、`artifact`、`releaseManifest`、`hostEnvironment`、`adapterDoctorResult` | [packaging.ts](../packages/contracts/src/packaging.ts)：构建来源、Skill / Bundle 摘要、许可引用、版本、doctor 与平台产物 |

`parseContract(name, unknown)` 同时执行严格结构和单记录关联校验，返回对应类型；不做值转换、默认填充或删除未知字段。`parseContractJson` 另负责 JSON 语法失败。错误统一为 `ContractValidationError`，包括 `code`、消息和结构错误的 `issues[{path,message}]`。未知版本、缺字段、非法路径和单记录关系错误为 `INVALID_CONTRACT`；这里只支持 schemaVersion / coreProtocolVersion 1，旧 DSH schema 不转换。

四种 format 的实际实现见 [validation.ts](../packages/contracts/src/validation.ts)：`repo-path` 为非空相对 POSIX 路径，禁止空段、`.` / `..`、反斜线、冒号、控制字符、Windows 设备名和末尾空格 / 点别名；`absolute-path` 接受 POSIX、Windows drive / UNC 的绝对路径并拒绝点段和控制字符；`utc-timestamp` 使用 `Z`、真实公历日期、秒或 1–3 位毫秒；`semver` 使用完整 SemVer，支持 prerelease / build，禁止浮动版本。项目文件路径与 Run 内证据引用都使用 `repo-path` 的词法规则，解析根由使用方决定。内存请求和 `repoIdentity` 的仓库定位字段允许绝对路径，便携产物不允许本机绝对路径。

`Snapshot.paths` 明确区分 file（rawContentHash、100644 / 100755）、symlink（原始目标文本、120000）、gitlink（commit、160000）和 missing（deleted=true、mode=null）。每项 `index` 记录 stage / blob / mode，空数组表示没有索引项；stage 0 不与冲突 stage 共存。快照还包含治理文件与 Planning 的摘要引用、协议来源和 adapterConfigHash。对象 ID 允许 SHA-1 / SHA-256 形状；对象是否存在和快照是否完整由 K3 检查。

`RunState` 区分 initialUserChanges 与 acceptedSnapshot 的引用 / 摘要；currentTaskId / currentAttempt / currentRequestId 同时存在或同时缺省。`resultRefs` 使用 `{identity,ref}`；pendingOperation 分 execute / verify / commit，提交另含 parent、paths、expectedTree、messageHash。reconciliation 保留原执行身份和唯一 successor 预留，承接 Run 记录 reconciledFrom。静态校验验证同一记录的身份、时间及摘要一致性；锁、CAS、跨记录唯一性、历史状态转移和崩溃恢复仍由 K3-L / K3-R 实现。Run 布局保持 `$(git rev-parse --git-path dev-harness-runtime)/runs/<run-id>/run.json`，不增加第二种状态文件。

[validateResultForRequest](../packages/contracts/src/binding.ts) 绑定结果与请求的 runId / taskId / attempt / requestId / snapshotHash，核对声明路径、验收 ID、命令 argv / cwd、完整证据覆盖与当前 Task 的四路径收口。`completed` 必须有全部 passed 检查和 closure；其他三类必须有 reason，可以只提供已执行检查。错误结果为 `INVALID_RESULT`，声明越权路径或 Worker commitSha 为 `AUTHORIZATION_VIOLATION`。`assertSnapshotHash` 的边界摘要不等时为 `DRIFT_DETECTED`；`requireExecutionCapabilities` 缺运行能力时为 `CAPABILITY_MISSING`，pluginPackaging 不作为运行能力门槛。

这些 API 校验的是声明。证据引用的 SHA-256、受控验证是否真实运行、命令前后内容边界、symlink / realpath、用户原有修改、实际 HEAD / index 和 Planning delta 仍须 Core 独立核实；通过解析不会自动授予提交或自动启用 Executor。`AcceptedTaskExecutionResult` 也是数据类型，调用解析器不能产生可信接受资格。

[interfaces.ts](../packages/contracts/src/interfaces.ts) 固定 TaskExecutor / PluginPackager / PlatformAdapter / Registry 接口。Executor 的取消使用 AbortSignal，只有执行树静止后才允许以 AbortError 拒绝；共享 [Executor Contract Tests](../tests/contract/executor-contract.mjs) 通过可注入 harness 复用场景，当前只有 Fake Executor 的接口证据。Packager 的 validate / pack 同时显式接收原构建 input，便于保持输入摘要绑定；pack 必须使用已成功验证且未漂移的目录，实际摘要与产物校验由 K10-B 实现。

## 10. K2 项目与 Planning 读取实现

[Core](../packages/core/src/index.ts) 提供 `discoverProject(cwd, options)`、`readPlan(project)`、`selectTask(plan, selection)`。Discovery 使用真实 Git 解析主仓 / linked worktree 的 repoRoot、privateGitDir、HEAD 和 `--git-path dev-harness-runtime`，只读取、不创建状态目录。显式 docsRoot 优先；双根先按治理链接判定归属，再以唯一 Dashboard 归属判定，不能证明时拒绝。doctor 模式可返回缺少 HEAD / 项目契约的 issues，不将该项目升级为可执行状态。

HARNESS 读取“已确认命令（人工维护）”内按列名识别的表格，收集 confirmed 命令，至少包含 test / quick / bugfix / full 之一。重复列、重复用途、嵌套表格和隐藏 HTML 拒绝；候选命令不获得执行资格。旧单值列表不自动取得执行资格；错误说明用途、命令、状态三列及 `dev-harness-commands` 迁移入口。Context 刷新保留人工确认区，不能代替命令确认。读取层只返回命令文本；K4-V 复用该解析器冻结来源、核对 literal argv 并在受控进程中独立验证。

列名支持精确的中英文对照，例如 `用途（Purpose）`、`命令（Command）` 和 `状态（Status）`，也接受对应英文在前及半角括号。重复含义的列仍须消除。`N/A` 表示该用途没有可执行入口。只读 `doctor` 会指出命令或活跃表的文件、相关行和字段。已确认命令含前置环境赋值、`source` 或 shell 组合时，诊断标出该用途并保留其他用途。只有真正需要自动派发时才需准备具有相同验证范围的独立入口。

Planning 使用 [markdown-it 的结构 token](https://markdown-it.github.io/markdown-it/documents/Architecture.html)，固定依赖 15.0.2。仅在目标段落中读取表格与顶层有序列表，按表头映射字段；转义管道保留为单元格内容，代码块和普通段落中的任务示例不形成工作顺序。原始表格行另校验列数，避免解析器自动补齐 / 截断掩盖坏输入。单份 Planning Markdown 限 2 MB，超限明确拒绝，不截断后继续选择。

`readPlan` 返回 `order`、`tasks` 和本次读取的 `references[{path,sha256}]`。Task Packet 的标题须与 ID 一致，并检查背景、执行上下文的四类输入、范围、影响文件、验收 checkbox、验证方法和停止条件章节；缺项标为 contextComplete=false，选择时阻止执行。该结构检查不等于证明需求内容正确或所有执行条件已经满足。

归档查询只读索引与被依赖 ID 的快照 / 证据引用；不会预读其他任务的历史正文。首次闭合使用 ID.md，后续要求索引 `关闭次数` 连续且日期不倒退、`前次` 列链接紧邻前次快照，正文也链接前次快照。重开交接须从当前任务包链接最新快照，在 `scope.archivePath` 声明目标里程碑的下一合法路径。目标索引须预先包含 `关闭次数` 和 `前次` 两列。Core 在派发前核验全计划的关闭链，在验收时从原快照重验，保护各次历史正文及其验证证据。首次关闭仍支持原有四列索引。依赖仍在活跃表时始终未完成，旧归档不能使其通过。索引、相关闭合记录和证据文件的原始字节摘要进入 references。

选择返回 selected / blocked / completed(queueExhausted)。不存在的 explicit Task 抛 `PlanningError` / TASK_NOT_FOUND；结构损坏、缺文件、空白 blocker、未知状态、缺失 ready 顺序项等抛带 code、path、可用行号的错误。非空且不符合“无”规则的 blocker 返回 blocked。all-ready 每次只选一个 Task，调用方须在接受结果后重新读取，不能缓存整批任务直接执行。

相对 Markdown 引用与 K1 的持久路径字段不同：链接允许 `../`，但规范化及 realpath 后须留在真实仓库内；禁止 URL、query、fragment、反斜杠、控制字符和路径大小写别名。已存在的 symlink 逐段检查，避免越界读取。上述检查是读取时检查；启动前的并发漂移和全内容快照由 K3 负责，未接受的 Run 归档与 pendingOperation 门禁由 K3-R / K4 联合完成。

## 11. K3 内容快照与漂移门禁实现

`captureSnapshot` 接收 K2 的 ProjectContext、当前 Task、PlanningReference、协议来源与 Adapter 配置摘要；重新读取真实 Git 和文件字节。它不创建 Run 状态。`serializeSnapshot` 定义持久记录的稳定 JSON 字节及末尾换行，`hash` 对完整记录取 SHA-256；`snapshotBoundaryHash` 仅排除 capturedAt，供重复捕获比较。

Snapshot 增加必填 indexFingerprint、indexFlags、dirtyPaths、stagedPaths。indexFingerprint 绑定全部 stage / blob / mode、assume-unchanged / skip-worktree 标志和暂存 raw diff；不依赖易变的 index stat cache。dirty / staged 分类写入受摘要保护的 Snapshot，外层兼容数组必须与记录一致。路径覆盖 tracked、untracked、ignored、删除、文件模式、原始 symlink 目标和 gitlink；脏或未初始化的 submodule 明确阻止捕获，不以单个 commit 冒充其内部修改。

文件 rawContentHash 始终按原始字节计算。判断工作树是否有修改时，Core 将捕获字节、有效属性与原 index blob 送入隔离临时 Git 仓库，由 Git 自身处理 text / eol / autocrlf / ident / working-tree-encoding；不改写项目，不运行外部 filter。项目配置了外部内容 filter 时返回 UNSUPPORTED_PROJECT_FILTER。转换行为依据 [Git hash-object](https://git-scm.com/docs/git-hash-object) 与 [Git v2.43.0 convert.c](https://github.com/git/git/blob/v2.43.0/convert.c)，LF/CRLF 和 UTF-16LE 有实际 Git 正反例。

捕获前后核对 Git 身份、index、路径列表和转换设置，逐文件核对打开前后身份与 stat，完成前再次检查全部观察值。遇到读取期间变化返回 DRIFT_DETECTED；这不是文件系统原子快照，也不保证检测两次观察之间被完全恢复的瞬时改动。执行期持锁见 §12，独立验证进程的隔离见 §14；实际宿主 Worker 的隔离由对应 Adapter 证明。

`assertUnchanged` 比较完整边界；`assertTaskStart` 阻止任何预存暂存内容、scope 与初始用户修改重叠及初始修改漂移。`verifyOwnedTransition` 限制代码 scope 和当前 Task 的四个 Planning 收口路径，保护初始用户内容，禁止未授权 HEAD / index / branch 变化。新 symlink 逐段解析，不能指向仓库外或 Git 私有目录。允许的路径仍必须通过 Core 提供的 `verifyOwnership`，该回调核验可信操作记录绑定的 runId / taskId / beforeHash / afterHash / 实际路径集合；Worker 的 changedFiles 或自行生成的摘要不构成证据。K4-V 接通持久操作证据和独立验证，K3 的回调测试只验证此接口的门禁。

`verifyAuthorizedCommit` 只读校验已经发生的提交：授权、完整快照摘要、当前实际 HEAD / branch / index、唯一父提交、预期 tree、原始 messageHash、精确文件集合及提交后内容均须一致，忽略 Git replace refs；不执行 commit、hook 或发布。no-commit 不接受 HEAD 前进。上述 API 与 K3-L / K3-R 的锁、状态和恢复共同由 K4 接入统一编排。

## 12. K3-L 私有存储与互斥实现

Core 的 `acquireLock` / `withLock` / `releaseLock` / `inspectLock` 使用每个 worktree 私有状态根中的 `.orchestrator.lock/`，获取和释放以及持锁读写共同遵守独占 `.orchestrator.guard/`。handle 由本进程 WeakMap 登记，序列化后或自行构造的对象不能作为 handle；同一 handle 的操作和释放排队执行。每次操作重新向 Git 确认 repoRoot / privateGitDir / stateRoot，并检查目录、权限和磁盘 ownerToken；写入发布前再次核验 owner。

Linux 使用 boot ID 与 `/proc/<pid>/stat` 的启动 ticks 区分进程身份，依据 [Linux proc 文档](https://www.kernel.org/doc/html/v6.15/filesystems/proc.html)。这只足以识别当前 owner；PID 消失、身份缺失、损坏 metadata 或遗留 guard 都不能证明旧子进程静止。当前实现返回 LOCK_OWNER_UNKNOWN 并保留现场，不自动回收 stale lock。其他平台可使用独占目录原语，但缺少启动身份时同样报告 unknown，不以 PID 或过期时间替代证据。

`createRun` 只创建新的 Run 目录和 CREATED / DISCOVERY / revision=0 记录。`readRunAtRevision` 与 `compareAndSwapRun` 显式指定目标 runId 和 expectedRevision；CAS 只能增加一版，拒绝溢出、倒退时间和修改创建身份 / 授权 / 协议 / 初始用户边界。RunState.repoIdentity 保存创建时身份；后续 Git HEAD 从 acceptedSnapshot 读取。一个 worktree 锁可读写该 worktree 的多个显式 Run，供 K3-R 在同锁内记录对齐来源与唯一 successor；锁 metadata 的 runId 标识 orchestrator，不是第二份 Run 状态。

唯一权威记录仍为 `<run-id>/run.json`。写入先在同目录独占创建临时文件，完整写入并 sync，重验 owner、目标和临时文件身份，再发布完整文件；更新使用 rename，首次发布使用不覆盖已有目标的 link，随后移除临时链接。支持时执行目录 fsync。[Node 24.15 FileHandle.sync](https://nodejs.org/download/release/v24.15.0/docs/api/fs.html#filehandlesync) 的行为依赖 OS 和设备，进程退出测试不能推定断电保证。半写临时文件不用于状态恢复；首次 link 后临时链接尚未移除的异常窗口会因非唯一 inode 安全停止，需核验现场。

`createAttempt` 创建 attempts 下的日志与 snapshots 目录；`writeResult` / `writeSnapshot` 发布当前 attempt 的不可覆盖证据，引用按精确持久字节取 SHA-256。`readEvidence` 限制 Run 内路径并复核摘要，拒绝 symlink / 硬链接别名和路径大小写别名。`writeSummary` 只从指定 revision 的 run.json 投影派生摘要，不接收调用者自报完成状态。

存储层不把 Schema 合法或证据落盘当作 Task 完成证明，不执行恢复状态机，也不自动追认目录中未引用的 result。K3-R / K4 负责证据来源、状态转移、初始边界与 pending operation 的跨记录一致性。文件与目录检查针对本地文件系统及遵守同一锁协议的 Core；真实 Worker 的私有状态隔离仍须 Adapter 验证。

## 13. K3-R 恢复与显式对齐实现

`initializeRun` 先验证当前真实初始快照，写入 Run 级初始证据和仅含 seedHash / 引用的初始化意图，再创建唯一 run.json；`resumeRunInitialization` 只补建同一意图的确定中断窗口。已有 Run 返回当前 revision，不覆盖进度。`readCurrentRun` 和 `listRunIds` 用于持锁诊断；所有写入仍须显式 expectedRevision。初始化证据位于 results/run-evidence，不伪造 Task / attempt，也不是第二份状态。

`resumeRun` 重新核对当前授权、Adapter、配置与协议，验证引用字节和实际快照，并通过可信 Core 验证器确认静止、checkpoint 来源及独立验收。缺少验证器时停止。纯函数 `decideRecovery` 只分类，不授权持久状态转换。execute / verify / commit 分别使用本阶段 before 边界，原始请求快照独立核验。恢复产生新 attempt / requestId；执行 checkpoint 的延续用新 execute-intent 绑定前序记录，不能复用旧 Session。

恢复可返回重新执行、采纳已核实 Worker 结果后重新验收、补记已验收结果、交回 Core 提交桥接或停止。实际提交只有在 parent / tree / message / 路径和当前边界均符合冻结意图、且独立验收成立时才能补记；恢复 API 不自行 commit。确定命名的恢复证据在 CAS 前中断后可以精确复用，不能通过目录时间猜测最新结果。

`reconcileRun` 验证显式 resolution 和当前 Planning / 内容；保留归档须重新独立验收。它只记录对齐，保留原失败状态、pending 历史和 completedTasks，不修改 Planning。`assertNewRunAllowed` 阻止未决操作、未接受归档、未知初始化窗口和未消费的对齐记录。`createReconciledSuccessor` 先 CAS 预留唯一 successor，再补建该 ID；验证双向绑定及无环，并使已完成历史不永久约束后续正常提交。

K4 已将这些接口接入 CLI 的可信服务入口；生产 Adapter 尚未实现。K4-V 已实现独立验收证据链的恢复验证，Adapter 仍须证明 Worker 来源与静止。fixture 回调不能作为宿主能力证据。操作说明见 [RECOVERY](RECOVERY.md)。

## 14. K4-V 独立验收与受控提交实现

`freezeAcceptanceInputs` 在派发前固定原始 Task 验收文本、HARNESS 确认命令、Git Workflow、Planning 和 verificationPlan.sources 的字节与摘要。验收 ID 必须覆盖所有原始标准；literal argv 不接受 shell 展开。仓库内直接文件入口、package-manager 的 package.json 及其可识别的直接 script 入口必须纳入 sources。动态导入、复杂 shell、递归脚本及测试配置依赖由可信 Core 编排器显式列入完整验证基线，当前实现不自动推断这些依赖；不能把 Worker 声明当作该清单的来源。

`verifyTaskAcceptance` 重新验证结果身份、完整文件变化、初始用户内容、当前边界和 Planning 生命周期。`validatePlanningDelta` 只允许当前 Task 收口、等价链接搬迁、归档索引追加与最近五项摘要更新；其他任务的状态、优先级、依赖、执行顺序及原始验收文本保持一致，包括附加说明表。Worker control verifier 必须核验绑定本次身份、前后边界的实际宿主控制证据；未提供或无法证明权限与静止时拒绝验收。

验证命令通过 Linux provider 在独立 user / PID / mount / network / IPC / UTS / cgroup namespace 内执行。项目复制为只读镜像，完整内容与快照匹配后覆盖冻结验证源；不暴露宿主 HOME、Git 私有目录、凭据环境或 WSL 入口。仅显式声明的既有产物目录可写，初始用户修改、源码、Planning、验证源和已跟踪文件不能作为产物。产物纳入后续接受快照，但不计入本次 Task 提交集合。此能力目前只在 WSL2 实测；子模块、外链或特殊文件等不支持输入明确拒绝。

provider 使用固定原生 bubblewrap 和 Python 可执行文件摘要、绑定 namespace init 的 pidfd、两道执行门禁和 monitor 等待来确认结束。取消、超时及后代进程无法证明静止时拒绝成功；控制进程退出或管道 EOF 不释放项目命令。挂载使用固定目录描述符，执行命令前关闭这些描述符。实现依据 [Bubblewrap](https://github.com/containers/bubblewrap) 与固定 [v0.9.0 源码](https://github.com/containers/bubblewrap/blob/v0.9.0/bubblewrap.c)，不是对任意参数或其他宿主的隔离承诺。

provider 信任检查失败时报告实际路径、属主 UID、当前 UID 与权限；父 user namespace 可能把 root 属主映射为未映射 UID 65534，不能直接据此修改宿主权限或放宽检查。Codex 外层 namespace 已固定只读挂载 `/usr`，桥接来源在核对 canonical 路径、文件类型与权限后复用该挂载，不再重复挂载 `/usr` 内的系统工具；独立执行入口仍使用明确的私有目标挂载。

Core 记录实际命令的 stdout / stderr、退出码、身份、时间、前后快照和隔离证据。必需人工验收只能来自外部用户确认服务，Worker 的确认文本无效。全部通过后签发与当前 lock handle / revision 绑定、仅可消费一次的进程内 capability；序列化对象不能获得提交权限。`finalizeWithoutCommit` 再次校验边界后推进 Run；授权为 task 时必须使用提交桥接。

`commitAcceptedTask` 由可信项目策略读取冻结的 Git Workflow 并给出精确 message / paths，不替项目补默认策略。桥接先检查原生 Git、有效配置、hook、签名与外部 helper；需要执行不受控 hook / filter / signing 的项目拒绝，不能静默关闭规则。临时 index / 对象目录先预测 tree，保存 `commit-ready` 意图后逐文件暂存，核对暂存集合和 tree，保存 `index-staged` 后创建一次真实 commit，并核验 parent / tree / message / 内容 / HEAD。失败保留现场；不执行 push / PR / tag / release / deploy。

`createAcceptanceRecoveryVerifier` 按 pending 的精确引用重建冻结输入、Worker control、Planning、各命令输出与快照链，再独立接受恢复。Core 私有证据存储与 Adapter 的可信控制验证仍是信任边界；文件存在或 hash 格式本身不授予权限。提交和 no-commit 的 accepted 证据使用同一确定名称及稳定时间，CAS 前中断后可精确复用；不会重复 commit 或重复完成 Task。准备提交但尚未暂存的 `commit-ready` 必须前后引用相同。

本任务验证 Linux 验证进程、真实本地 Git 和 Core 接口；Worker control / 人工确认采用明确标记的接口 fixture。Codex / DSH 的真实 Worker 权限、Session 与凭据边界由 K5 / K6 实测，不因本任务通过而标记为可用。详情见 [K4-V 验证记录](verification/K4-V.md)。

## 15. K4-W 共享 Worker 与父上下文实现

共享 Skill 仅维护 [run](../skills/run/SKILL.md)、[status](../skills/status/SKILL.md)、[worker](../skills/worker/SKILL.md) 三份源码。平台包只转换路径、调用语法和 manifest 元数据，不复制任务选择、授权或收口规则。Skill 通过统一 CLI 调度；入口或宿主能力缺失时明确停止，不以手工父对话执行替代 Runtime。

`prepareWorkerInvocation` 接收已校验的 TaskExecutionRequest 与从可信 Bundle 取得的 Worker Skill 字节 / 摘要，生成固定请求和四个环境标记。prompt 定向引用 AGENTS、HARNESS、Dashboard、当前 Task，携带结构化 scope / verificationPlan；不接收旧 Conversation 或任意额外环境。JSON 中的反引号和标记字符转义，避免数据关闭请求块。Skill 上限 64 KiB，请求数据上限 128 KiB；超限拒绝，不能截掉授权或验收字段后继续。

CLI 在解析 run 模式之前检查 Worker 标记；`DEV_HARNESS_WORKER=1` 下任何 run、resume、reconcile 都以 AUTHORIZATION_VIOLATION / 退出码 5 拒绝，包含显式 Task、缺参数或未知模式。help / version 保持可读；K4 接通 doctor / status 与运行命令的可信服务入口。Core 也拒绝 Worker 再次创建 Worker invocation。环境标记是递归门禁，不替代 Adapter 的 OS / 宿主权限证据。

`appendAttemptLog` 只允许 Core 在持锁、同一 revision、当前 RUNNING / EXECUTE 身份下向已有 stdout.log / stderr.log / events.jsonl 追加原始字节。每块至多 1 MiB，总日志不截断；输入立即复制，追加串行，检查目录、文件身份、唯一硬链接与 owner，写后 fsync。中断留下的部分输出保留供检查，不作为 Task 完成证明。Worker 没有写这些路径的权限。

`captureAttemptLogRefs` 为当前身份或 Run 精确 resultRefs 中的历史身份流式计算完整日志摘要；缺文件、symlink / hardlink、路径漂移或错误 requestId 均拒绝。旧日志只读资格不授予追加权限，日志操作不更新 run.json。

`readParentContext` 只读指定 revision 的 run.json 及其精确引用，输出八个字段：runId、taskId、status、summary、verificationSummary、commitSha、nextTask、logRef。verificationSummary 只计 Core 已接受记录，summary 使用 Core 状态文本，不回显 Worker summary / reason、源码、命令、日志或 JSONL。logRef 是 stdout / stderr / events 三个已核验私有 EvidenceRef 的集合；没有 Task 时为 null。nextTask 当前为 null，后续 Orchestrator 重读 Planning 并完成选择后才可报告下一任务。summary.json 或 Worker completed 声明不能改变父上下文状态。

本任务提供接口和共享源码，没有启动真实宿主。可复现结果见 [K4-W 验证记录](verification/K4-W.md)。

## 16. K4 串行编排与 CLI

`startRuntimeRun` 只接受显式注册的可信 `RuntimeServices`，先 probe 执行能力、校验项目和新 Run 门禁，再持锁初始化真实快照。每次循环都在已接受边界内重读 Dashboard；准备器显式给出单 Task scope、原始验收及完整验证源。Core 校验请求并冻结输入，保存 dispatch 证据和 pending execute 后调用 Executor。最初的 pending operation 就是执行意图；`execute-intent` checkpoint 专用于恢复时关联前一 attempt，不把冻结输入伪装成前序执行检查点。

Worker 结束后先证明静止，再保存结果、实际结束快照和控制证据；completed 仍需 K4-V 独立验收。blocked / failed / partial 分别停止为 BLOCKED / FAILED / INTERRUPTED；只有已接受完成才继续重读。no-commit 在同一 Run 继承 accepted boundary，并一直保护最初用户修改。未解决的 pending 操作及未接受归档阻止另起 Run 绕过。

`resumeRuntimeRun` 复核原授权和环境，通过既有恢复判定后执行新 Session、重新验收已结束结果或继续冻结提交。已通过验收的 verification-passed，以及 commit-ready / index-staged，使用 `resumeAcceptedTaskCommit` 重验原链并继续原 message / paths / tree；真实已发生提交由 adoption 采纳。取消在执行和提交入口检查；已开始的 Git 操作保留可恢复边界。无法证明 Worker 或独立验收 namespace 静止时保留锁与现场，不能用一类进程的静止证据代替另一类。

`inspectRun` / `inspectParentContext` 从唯一 run.json 进行无锁一致读取，核验引用摘要、worktree 身份及读取前后的权威字节；日志在同 revision 内增长也返回明确重试错误。状态查询不创建目录、不要求取得运行锁、不写 summary.json；输出仍为八字段紧凑投影。

CLI 提供 doctor、status、run（--task / --next / --all-ready）、resume 与 reconcile。参数冲突或未知 Adapter 退出 2，blocked 退出 3，执行或验收失败及 partial 退出 4，漂移 / 授权 / 互斥拒绝退出 5，取消退出 130。默认不提交；--commit-each / --no-commit 与 --commit task|deny 互斥。resume 未提供 expected revision 时只读取得当前值，再交给 Core CAS；不能借此修改 Run 授权。reconcile 只接收已由可信 Core 持久化的显式 resolution 引用，不能把用户 JSON 当作已验证的同意或证据。

通用独立 CLI 可以运行只读 doctor / status；宿主 Executor 未显式注入时运行命令返回 CAPABILITY_MISSING。Codex 插件 launcher 已增加包内锁定来源的服务装配，但实际 Task 派发仍按 K5 独立验收。测试以显式注入的 Fake Executor 调用同一 Core，真实 Git、Planning 收口和 bubblewrap 验收证明公共流程，不证明 Codex / DSH 能力。CLI 使用固定 esbuild 将 Core 与依赖打入 ESM bundle；独立 tarball 在空 store 离线安装后实际验证项目发现和 Markdown 读取。验证记录见 [K4](verification/K4.md)。

## 17. K10-B 共享打包流水线

`PlatformRegistry` 是运行与打包入口共用的显式平台注册表。默认 codex、dsh、cursor、opencode、antigravity、agent-plugin 仅提供 ID 元数据；只有可信调用者注入的 `RuntimeAdapter` 或 `PluginPackager` 才增加相应能力。CLI 的 `dhr build|validate|pack --adapter ID` 使用同一实例；参数中的项目路径必须等于 BuildPipeline 根目录。未注册的 ID 与已知但无 Packager 的 ID 分别报 UNKNOWN_ADAPTER、CAPABILITY_MISSING；环境或项目文件不能注入执行代码。

`BuildPipeline` 的阶段依赖严格为已编译 bundle → `generate` → `validate` → `pack`。任何阶段都不隐式运行前一阶段。输入先通过 `PluginBuildInput` 严格 Schema 和关联验证，协议字段与 `protocol-lock.json` 精确一致；实际上游 checkout 的 HEAD、干净状态及锁定文件逐个核验。本仓 Skill、bundle、分发声明均核对实际 SHA-256；共享元数据须等于 `build/manifests/metadata.json` 和真实声明文件生成的值。显式构建时间进入归档，不采用当前时钟。未提交本地输入标记 `localUnversioned`，不得将其表述为可分发 release。

生成记录绑定完整输入、来源提交、协议锁摘要、规范摘要和目录文件摘要。公共静态验证覆盖设计 §29 十项，以显式封闭 JSON Schema、精确文件 allowlist、Skill frontmatter、版本字段和引用字段为依据；平台特有格式由各 Packager 验证。可信 Packager 回调后再次核验来源，validate / pack 还重查生成树；报告只在实际目录与生成记录吻合时落盘。每平台阶段锁防止并发互删，根目录 manifest 锁序列化跨平台合并；崩溃锁不自动删除。`pack` 只读取已通过的验证记录，打包后重查原树与每个产物的文件、大小、SHA-256，再写 `dist/manifest.json` 与本地构建证据。平台构建成功不能推断宿主执行、安装 smoke 或对外分发许可。确定性 ZIP / USTAR gzip 与 golden 更新规则见 [打包文档](PACKAGING.md)，专项记录见 [K10-B](verification/K10-B.md)。
