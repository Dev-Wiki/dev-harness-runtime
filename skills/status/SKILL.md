---
name: status
description: 查询 dev-harness-runtime Run 的紧凑状态、验证摘要和私有日志引用；不启动任务、恢复执行或展开完整日志。
---

# Status

从本 Skill 实际 `SKILL.md` 所在目录解析 `../../scripts/dhr.mjs`，规范化后要求它是同一插件包内的普通文件；存在时固定通过当前 Node 执行 `node <该绝对路径> ...`。只有平台分发确实不携带该文件时，才使用 PATH 中已安装的 `dhr`。不要搜索项目目录、其他插件缓存或任意同名脚本作为入口。

通过上述受信入口的 `--help` 确认受支持的只读状态入口，再按用户指定的 Run 查询。使用 `status --run <run-id>`（也支持位置 Run ID）；入口缺失时说明不可用并停止，不自行从结果目录推断执行状态。

普通对话任务尚未通过 Core 建立 Run 时，说明该任务没有可查询的 Run ID。用户在进行中的任务里顺便问状态时，可依据原对话已观察到的进度作答，并依其原授权继续任务。只有明确要查另一个既有 Run 而无法定位时，才请用户提供 ID。

用户明确请求插件安装自检时，只运行包内入口的 `--version` 与必要的 `--help`，报告实际版本和入口类型后停止；自检不调用 run、resume 或 reconcile，也不读取项目计划或私有 Run 状态。

只展示 Core 返回的 runId、taskId、status、summary、verification summary、commitSha、nextTask、logRef。缺失字段省略；错误或能力限制写入简短 summary，不捏造完成记录。nextTask 只是 Core 提供的信息，不授予执行权限；commitSha 只采用 Core 接受记录。

唯一权威状态是该 worktree 私有 Git 路径下 dev-harness-runtime Run 目录内的 run.json。summary 是可重建投影，结果和日志是被引用证据；不能用“最新 result”、日志内容或归档存在替代 run.json，也不能写回、修复或创建状态。

verbose 也只增加已核验的日志引用，不默认展开 transcript、完整构建日志、diff、源码或 JSONL。只接受 Core 已确认存在且位于对应 Run 私有目录的 logRef；不能为缺失日志编造链接或复制日志到第二状态树。

此 Skill 不调用 run、resume、reconcile，不领取任务，不提交或发布。在 Worker 环境中也保持只读，并遵守 Core 的私有状态访问限制；没有受控状态接口时停止，不直接读取受限 Git 私有目录。
