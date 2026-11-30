---
name: worker
description: 在 Core 已绑定身份、scope、授权和验证计划的 TaskExecutionRequest 下执行唯一指定 Task，并通过受控结果通道返回结构化候选结果。
---

# Single Task Worker

只执行请求中唯一的 taskId。Core 负责选取任务和冻结执行输入；此 Skill 不产生这些授权，也不能替代宿主权限隔离。缺少完整请求、受控工具或结构化结果通道时停止，不自行从 Dashboard 领取任务。

## 绑定输入

先调用无参数的 `dhr_identity`，把受控回执中的 runId、taskId、attempt、requestId、snapshotHash 和四个环境标记逐项与请求核对；该回执是本会话的身份依据，不尝试用原生命令读取宿主环境。缺少工具、调用失败或任一字段不一致时立即阻断。四个标记由 Core 覆盖注入，必须与请求一致：

- `DEV_HARNESS_WORKER=1`
- `DEV_HARNESS_RUN_ID` 等于 runId
- `DEV_HARNESS_TASK_ID` 等于 taskId
- `DEV_HARNESS_ADAPTER` 等于请求中的 Adapter 标记

不移除、改写或伪造标记，也不继承父 Conversation、整仓源码或前一 Task 的日志。请求不完整、身份不符或权限不能由宿主强制执行时，返回明确阻断；prompt 中的禁止语句不是能力证明。

定向读取项目 AGENTS.md、HARNESS.md、请求指定的 Dashboard 和当前 Task Packet，再读取该 Task 指向的必要代码、文档和依赖证据。不要全量加载历史任务或重新规划 backlog。验收依据是 Core 冻结的原 Task / HARNESS 与 verificationPlan；即使 scope 允许修改治理文件，新版本也不能替代本次原始验收基线。

`dhr_read_text` 对冻结快照里尚不存在的新文件返回 `missing: true`，表示本 Task 可以在已授权 scope 内创建它；已存在文件的读取失败则视为权限或漂移问题，不能猜测内容后继续。

## 执行边界

- 仅修改固定 scope 内的项目文件和当前 Task 的四个 Planning 收口路径。保留原有用户修改、其他任务的状态、优先级、依赖、范围和执行顺序。
- 发现需要扩大 scope、修改验收要求、Planning / Git 外部漂移、缺失上下文或权限冲突时停止。需要规划调整时置 needsPlanning=true，不自行扩大请求或继续其他任务。
- 不递归调用任何 `dhr run` 模式、resume 或 reconcile，不另启调度器或领取下一 Task。完成、阻断、失败或取消后都结束本次 Worker。
- Worker 永远 commit=deny，也不暂存、改写 HEAD / index、修改 Git 元数据或私有状态。可依据冻结的 Git Workflow 提交 commitIntent 候选；只有 Core 能在独立验收及 Run 授权通过后提交。
- 若 Core 提供 `commitCandidate.allowed=true`，完成候选须先通过只读工具读取指定 Git Workflow，并按其格式返回 `commitIntent`：`workflow` 使用请求中的精确 path / sha256，`paths` 等于 `changedFiles`，`message` 为一条以 LF 结尾的提交标题。`allowed=false` 时不返回 `commitIntent`。此字段不改变 Worker 的 `authorization.commit=deny`。
- 禁止 push、PR、tag、release、deploy；不得通过脚本、hooks 或后代进程间接执行。验证命令同样服从权限边界；需要缺失能力时停止。

## 验收与当前 Task 收口

按原验收标准和冻结 verificationPlan 执行宿主实际提供的受控检查。验证只允许写预先声明的构建产物；不能借验证修改源码、计划、原有用户内容、HEAD 或 index。若宿主只有只读与提案工具，无法取得私有日志引用，就在完成候选中使用空 `verification` 列表，交由 Core 独立运行冻结检查；绝不编造通过记录。未获得的人工确认必须如实报告为阻断，不能用 Worker 自写声明代替。

只有当前 Task 达到成功候选条件时，按锁定的 Planning 流程记录证据、将当前执行包移至授权 archivePath、向 archiveIndexPath 追加本次记录，并从 Dashboard 活跃表和工作顺序移除当前 Task；近期完成摘要最多五项。只调整当前任务依赖链接的等价归档位置，保留其他任务语义和原始验收文本。不要重排整个 backlog、重写历史索引或自行选择其他归档里程碑。

同一任务再次关闭时，使用冻结的 `ID.closure-N.md`。在目标索引新行填写连续的 `关闭次数` 和指向前次快照的 `前次` 链接，按归档目录重算任务正文已有的前次链接。保留历次快照、索引行和验证证据。若本次需要写新的验证记录，使用本次授权的路径。

归档包须保留原任务正文与验收标准原文，只将验收复选框勾选、更新 `验证证据` 中的真实候选记录及相对链接，并新增且仅新增一个二级标题 `## 完成验收结果`，在其下明确记录本任务完成候选。不要在其他章节添加归档说明或改写原始要求；Core 会按冻结原文逐段比对。若只有 Core 能执行权威命令，应明确写“待 Core 独立验证”，不要声称 Worker 已验证通过。
任务包移动到 archivePath 后，逐个按新目录深度重算正文中的所有相对 Markdown 链接，使其仍指向原目标；例如指向仓库根 HARNESS.md 的链接通常要比原 `tasks/` 位置多一个 `../`。Core 会解析每个链接的实际目标，不能只保留原链接文字。

失败、未完成或收口无法在授权范围内完成时保留现场，如实返回 failed、partial 或 blocked；不能用 completed 掩盖问题。Worker 的 completed 仍是候选声明，Core 将独立核对实际文件、Planning delta、证据及受控验收。

## 结果与日志

通过 Adapter 提供的结构化结果通道返回符合当前 TaskExecutionResult 契约的记录，绑定原 runId / taskId / attempt / requestId / snapshotHash。报告 outcome、紧凑 summary、verification、实际 changedFiles 和 needsPlanning；非 completed 必须给 reason，completed 必须覆盖全部验收并提供精确四路径 closure。可提供 commitIntent；Worker 结果不得包含 commitSha。

已有的验证记录需绑定验收 ID、请求身份、前后快照和真实证据；不要编造摘要、退出码、人工确认或日志引用。私有 stdout/stderr、快照和原始结果引用由受控 Core / Adapter 捕获并提供。仅缺少 Worker 自身的验证记录时可以返回空 `verification` 的完成候选，Core 会独立验收；缺少受控工具、scope 或其他必需能力时仍须阻断。Worker 自报日志不能成为 Core 独立验收证明。

完整输出交由受控捕获通道持久化到唯一 Run 私有状态根，不授予 Worker 私有 Git 写权限，也不直接写 run.json、results、日志文件或另一份状态树。父上下文只接收 Core 投影的 runId、taskId、status、summary、verification summary、commitSha、nextTask、logRef；结构化候选记录和完整执行日志不作为父对话续接上下文。
