# 确定性训练重放、不可变工件归档与独立进程 worker

## 当前已经完成的边界

- 进程启动阶段冻结完整 `ReplayRuntimeIdentity`：Git commit、入口程序集 SHA-256、卡表内容清单、规则 manifest、RNG／确定性 ID／开局协议和重放配置版本；新对局只复用冻结身份。
- 完整 JSONL 对局可转换为“精确工件身份 + seed + 两副原始牌组 + accepted／系统动作磁带”；`IArtifactReplayWorker` dispatcher 按 descriptor 完整指纹路由，绝不回退到当前 `main`。
- 测试服可写 `grandumi.replay_checkpoint.v1`：开局、每条 accepted／系统动作后的稳定点和终局均绑定 full/public/random digest；任一缺失、重复、乱序或分歧都会整局隔离。
- 每次测试服后端构建现在会把完整 publish、当时的 `/data/grandumi-test/Rulesets` 快照和标准 manifest 归档到 `/var/lib/grandumi-test-replay-artifacts/<engineArtifactId>/`。
- 新版归档由归档内历史 `GrandUMIServer.dll` 作为一次性独立进程 worker 执行真实重放；当前服务进程只负责按完整 artifact 指纹路由，不会用当前 `main` 代跑历史对局。
- 覆盖审计只有在历史 DLL 握手、完整动作重放、逐 checkpoint／终局核对和响应 lineage 复核全部通过后才写 `replay_verified`；准备成功或入口声明可用都不是重放成功证据。
- 当前进程现已提供统一 `LegalActionSet`、动作前隐私 observation、全有或全无数据集收集器、可复现 synthetic 训练命令、mask 强制推理与可玩的 AI 对战入口；synthetic 产物始终明确标记为非真人、非生产。

## 测试服不可变归档格式

最终目录只包含：

```text
<engineArtifactId>/
├── replay-artifact-manifest.v1.json
└── payload/
    ├── publish/        # 完整 dotnet publish 输出，包含卡表和 DSL
    └── rules/          # 部署时测试服规则包与 active-ruleset 快照
```

manifest schema 仍为 `grandumi.replay_artifact_archive.v1`，新版 `archiveVersion` 为
`grandumi.test-replay-artifact-archive.2026-08-29.v2`。文件名不变是为了继续读取已经发布的
v1 归档，不表示 v1 归档获得了新能力。manifest 冻结以下内容：

- 完整 `ReplayRuntimeIdentity` 与其 `manifestHash`；
- 全部目录、全部文件的规范相对路径、字节数、SHA-256 和 executable 标记；
- payload、publish、规则包三层聚合内容哈希；
- `GrandUMIServer.dll` 与卡表内容哈希，并逐字段交叉核对运行身份；
- 测试服实际服务入口：`/opt/dotnet/dotnet`、`GrandUMIServer.dll 8081`、工作目录 `payload/publish`；
- v2 独立 replay worker 固定入口：`/opt/dotnet/dotnet GrandUMIServer.dll --replay-artifact worker-host`，固定工作目录 `payload/publish`，任何 manifest 内命令、参数或工作目录偏移都会被拒绝；
- v1 归档继续可读，但必须保持 `available=false`、空参数和空 executable／工作目录；验证器不会修改或原地升级旧归档；
- `environment=test`、`productionRegistryEligible=false`，防止测试候选被误当作生产 registry。

manifest 使用规范 JSON 自哈希（计算时排除顶层 `manifestHash`）。验证器会拒绝未知字段、重复字段、非规范路径、路径穿越、Unicode／大小写冲突、符号链接或重解析点、缺文件、多文件、大小或哈希不符以及聚合身份不一致。

## 部署时序、不变量与失败恢复

测试服 `ops/server/deploy-test.sh` 的后端路径遵循：

1. 在 `publish.next` 构建完整输出；
2. 在归档根同一文件系统的 `.staging/capture-<pid>-<nonce>` 中稳定复制 publish 与规则包，两次扫描确认复制期间源未变化；
3. 生成 manifest，重新验证 manifest 自哈希、目录／文件集合、每文件与聚合哈希、入口程序集／卡表／规则身份；
4. 用目录 rename 发布为 `<engineArtifactId>`；最终目录在 rename 前不可见，残留 staging 永远不参与 catalog 或覆盖审计；
5. 同 artifactId 已存在时，只有目录集合、文件元数据和每个文件字节完全相同才幂等成功；无效或冲突归档一律失败且从不覆盖；并发发布由唯一 staging + 原子目录 rename 收敛为一个创建者和若干幂等读取者；
6. 用归档内历史 `GrandUMIServer.dll --replay-artifact verify-self` 重新加载归档卡表、DSL 和规则包，自证真实 `ReplayRuntimeIdentity`；v2 还必须启动固定 worker 入口并完成带完整身份哈希的握手；
7. 原子切换 publish 与测试服专用环境文件后重启。服务启动会重新验证最终归档、当前 publish、当前规则目录和进程身份；缺 manifest 或任一不一致均 fail closed；
8. 就绪和版本检查通过后运行真实覆盖审计。系统性协议／身份失败不会写出部分报告；单局 checkpoint 分歧、超时或执行失败只隔离该局。任一归档、启动绑定或审计失败都会恢复上一版 publish 和上一份环境文件并尝试重启旧服务。冲突归档本身保留用于排查，不会被静默删除或覆盖。

测试服 service 仅以只读方式访问 `/var/lib/grandumi-test-replay-artifacts`。候选服与正式服 service／部署脚本没有接入该路径，也没有启用该要求。

## 命令入口

命令必须由对应 publish 中的 `GrandUMIServer.dll` 执行。测试服部署脚本会自动调用；本地验证仍须遵守仓库 E 盘临时目录规则。

```bash
/opt/dotnet/dotnet GrandUMIServer.dll --replay-artifact capture \
  --publish-root /path/to/publish \
  --rules-root /path/to/Rulesets \
  --archive-root /var/lib/grandumi-test-replay-artifacts \
  --engine-commit <40位小写提交号>

/opt/dotnet/dotnet GrandUMIServer.dll --replay-artifact verify \
  --archive /var/lib/grandumi-test-replay-artifacts/<artifactId> \
  --dotnet /opt/dotnet/dotnet

/opt/dotnet/dotnet GrandUMIServer.dll --replay-artifact audit \
  --logs /data/grandumi-test/MatchLogs \
  --archive-root /var/lib/grandumi-test-replay-artifacts \
  --json /var/lib/grandumi-test-release/replay-coverage.v1.json \
  --markdown /var/lib/grandumi-test-release/replay-coverage.v1.md \
  --candidate-catalog /var/lib/grandumi-test-release/test-replay-artifact-candidates.v1.json \
  --dotnet /opt/dotnet/dotnet \
  --max-concurrency 2 \
  --stable-timeout-ms 15000 \
  --worker-timeout-ms 120000 \
  --probe-timeout-ms 45000
```

`verify` 先用当前验证器检查不可变文件集合，再启动归档内历史程序集执行 `verify-self`；v2 随后还会启动一次 worker 握手。规则 manifest 不是只在外层 JSON 中互相抄写，而是由历史代码、历史 DSL 和归档规则包重新计算并与归档身份核对。

## 六阶段 AI 最小端到端

1. **合法动作**：`LegalActionService` 是策略动作的统一无副作用枚举与校验入口。动作集合、候选、参数化 Prompt 约束和 mask 都有冻结 schema、自哈希与 `actionSpaceHash`；引擎执行时仍会在权威房间单读者队列中再次校验，过期候选只会被拒绝。
2. **动作前 observation**：`TrainingObservationBuilder` 只输出白名单字段。己方手牌可见，对手只输出手牌数量；牌库只输出数量；生命只输出公开的正面牌；账号、显示名、session、完整牌库和隐藏生命牌不会进入 observation。构建后还会做字段及敏感值扫描。
3. **数据集**：`TrainingDatasetMatchCollector` 必须在 accepted 动作应用前观察状态。系统动作只推进、不产标签；真人来源必须先有 `replay_verified`；任一 accepted 策略动作未命中当时的 `LegalActionSet`，会以稳定原因码隔离整局并清空该局样本。JSONL 按匿名组稳定切分、按动作前上下文去重，并由 manifest 绑定样本哈希、schema、动作空间和隔离计数。
4. **训练**：`--training-synthetic` 以固定种子串行运行双 AI 自博弈，导出 JSONL／数据集 manifest，再在 CPU 上生成首个候选动作类型模型。模型 manifest 自哈希并冻结数据集、样本、特征 schema、动作空间、评估和 lineage；`humanTrainingEvidence=false`、`productionEligible=false` 是加载门禁，不是说明文字。
5. **推理**：`AiDecisionCoordinator` 只把隐私 observation 与合法候选／mask 交给策略。超时、异常、越界、越 mask、Prompt 物化失败或执行前复核失败都会切到同样受 mask 约束的确定性安全策略；不会猜测动作 ID。
6. **可玩入口**：大厅“AI 对战（实验）”继续复用隔离于排位统计的 Bot 房间。当前 synthetic 基线会出牌、分配咚、攻击并处理 Prompt／防守；UI 明确说明未使用真人对局训练。

Windows 本地生成命令必须使用仓库 E 盘助手：

```powershell
. .\ops\windows\GrandUmiTemp.ps1
$aiTrainingDirectory = Get-GrandUmiTempDirectory -Category 'ai-synthetic'
dotnet run --project .\服务端WebSocket\GrandUMIServer.csproj -- `
  --training-synthetic `
  --output-dir $aiTrainingDirectory `
  --compute-device cpu
```

### 真人决策数据导出和复验

测试服通过 `GRANDUMI_REPLAY_CHECKPOINT_LOG=1` 和 `GRANDUMI_TRAINING_DECISION_CONTEXT_LOG=1` 记录稳定点、动作前局面摘要和合法动作摘要。导出和复验是离线任务，不调用外部模型，也不改变人机策略。使用可信的已结束对局日志只读快照和对应的完整归档快照，保持文件名及目录结构不变。日志含敏感信息，限制原始日志、归档和数据集的访问范围，禁止放入公共目录或提交 Git。

在仓库根目录执行以下 PowerShell 命令，其中 `$logs` 和 `$archives` 分别指向日志快照和归档快照。Windows 本地副本也需通过 E 盘助手创建。

```powershell
. .\ops\windows\GrandUmiTemp.ps1
$root = Get-GrandUmiTempDirectory -Category 'ai-human'
$logs = Join-Path $root 'logs'
$archives = Join-Path $root 'archives'
$output = Join-Path $root ('dataset-' + [Guid]::NewGuid().ToString('N'))
$options = @('--logs', $logs, '--archive-root', $archives, '--output', $output)
dotnet run --project .\服务端WebSocket\GrandUMIServer.csproj -- --training-human export @options
if ($LASTEXITCODE -ne 0) { throw "导出未通过，退出码 $LASTEXITCODE" }
dotnet run --project .\服务端WebSocket\GrandUMIServer.csproj -- --training-human verify @options
if ($LASTEXITCODE -ne 0) { throw "复验未通过，退出码 $LASTEXITCODE" }
```

测试服 Linux 环境以低权限账号使用 `/opt/dotnet/dotnet GrandUMIServer.dll --training-human export` 或 `verify`，参数同上，追加 `--dotnet /opt/dotnet/dotnet`。使用与归档兼容的运行环境。仅使用固定批次，避免持续追加的活跃目录。默认并发 2，可通过 `--max-concurrency 1` 降低资源占用。

- `export` 要求全新输出目录。重放进程在每步执行前采样，逐检查点和终局验证通过后才返回。控制进程按席位、动作序号、请求、动作内容、合法集合和现场局面摘要复核。推送次数会因连接而变化，校验时使用现场记录的 tick，样本保留离线重放值。
- 仅接受可识别的双人对战。人机、调试、海克斯、缺少新重放配置或缺少决策凭据的旧局均排除。系统动作、投降、平局申请等不生成策略标签。任一步证据不符就整局隔离。同局相同文件只计一次，同局冲突版本排除。不同对局的相同走法保留，便于统计选择频率。
- `samples.jsonl` 每行一条决策，只含当事人可见局面、合法动作、实际选择及脱敏来源。训练、验证、测试按对局哈希分组，尚未按玩家分组。原始账号、文件路径和牌组原文不写入数据集。胜负与回合数单独放在 `manifest.json` 的 matches 中，按 key 关联 lineage.matchId，不能作为决策输入。清单还包含排除原因计数、归档及覆盖报告摘要和样本 SHA-256。
- `verify` 用相同输入重新独立重放并对比两个文件，要求保留原日志和归档快照。退出码 0 表示通过，1 表示执行或复验失败，2 表示参数错误，3 表示无有效样本。空批次不会生成数据集。复验不改写原数据集。
- 不带子命令的 `--training-human` 仍只输出旧版覆盖门禁报告，`--output` 取报告文件路径。该报告没有逐决策样本，保持 No-Go。导出和复验也不会训练模型或开放生产资格。

### 计算设备与低内存默认值

当前实现不包含 CUDA、Torch、ONNX Runtime、ML.NET 或其他 GPU 运行时。所谓“训练”是对规范
JSONL 做确定性的动作类型计数、拉普拉斯平滑和对数权重计算；推理是对合法候选做字典权重打分。
两条路径都只使用 CPU，不会由 GrandUMI 申请显存，也不存在梯度、batch、梯度累积或混合精度可调。
`--compute-device` 目前只接受 `cpu`，传入 `cuda`、`gpu` 等值会直接失败，避免配置给出错误暗示。

训练命令默认使用低内存配置：

- 串行运行 4 局，每局最多 1000 次决策；不并行启动自博弈。
- 样本预算为 4000；`matches × max-decisions` 的最坏值超过预算时，在加载规则前拒绝启动。
- 托管堆软上限为 256 MiB；每 32 次决策、每局结束、数据集导出后和模型生成后检查。超限时允许一次阻塞 GC（以速度换内存），仍超限则安全停止。
- 数据集逐行写入并增量计算 SHA-256；模型训练逐行严格校验 UTF-8 JSONL 并只保留计数，不再把整份文件及全部反序列化样本同时留在内存。

可通过 `--matches`、`--max-decisions`、`--sample-budget` 和
`--managed-memory-budget-mb` 显式调整；样本预算硬上限为 50000，托管堆软上限允许范围为
128..2048 MiB。托管堆预算是应用层检查，不是操作系统硬隔离，也不包含本机其他进程的内存。
命令成功时会输出 `computeDevice=cpu`、`gpuAcceleration=false`、资源预算和本次观测到的托管堆峰值。

测试服 systemd unit 只启动常驻服务和 CPU 推理，不会自动执行 `--training-synthetic`。unit 的
`CPUQuota=50%`、`MemoryMax=768M` 约束常驻服务；手工运行的离线训练进程必须自行使用上述预算参数，
不能把 service 限额误认为离线训练隔离。

仓库随服务发布 `Training/Models/first-synthetic-model.v1.json`。也可通过
`GRANDUMI_AI_MODEL_MANIFEST` 指向另一个同 schema、同动作空间、非真人、非生产的 synthetic
manifest；文件缺失或校验失败会记录错误并回退内置同动作空间基线。

测试服 service 会启用 `GRANDUMI_TRAINING_DECISION_CONTEXT_LOG=1`，在 accepted 日志后写入与
`requestId` 绑定的 observation／legal-set／action-space／actionId 哈希，不写原始隐藏状态。
该开关不等于数据可训练；真人局仍必须经过不可变归档 worker 的完整重放验证，才能由离线收集器产标签。

## 独立进程协议与失败边界

- controller 只使用已验证 manifest 的固定入口；日志、请求和 manifest 自由文本都不能参与可执行文件、参数或工作目录选择。`--dotnet` 仅是部署／测试操作者提供的受信 host 覆盖，且文件名必须为 `dotnet` 或 `dotnet.exe`。
- 每次 probe 或单局重放都创建一个新历史进程。协议是 4 字节大端长度前缀加规范 UTF-8 JSON：worker 先发唯一 `hello`，controller 再发唯一 `probe` 或 `execute`，worker 返回唯一 `ready` 或 `result` 后关闭 stdout。未知字段、非规范 JSON、非法 UTF-8、截断、重复帧、额外字节和身份／哈希不一致均 fail closed。
- 默认请求上限 32 MiB、响应上限 16 MiB、stderr 上限 1 MiB；单局 wall-clock 120 秒、稳定点 15 秒、握手 45 秒，批量并发 2（允许范围 1..8）。请求超限不启动进程，输出或 stderr 超限会终止进程。
- 超时或外部取消会终止整棵子进程树并等待退出，不接受部分 checkpoint 或部分响应。异常退出、单局执行失败、重放分歧和系统性协议失败分别保留稳定原因代码。
- worker 启动时清空继承环境，只补最小 .NET／UTF-8 标记；以 root 执行时会尝试降为 `grandumi`，否则尝试 `nobody`。重放引擎关闭外部画像查询，避免排行榜／称号数据库写入归档工作目录；响应发送前再次验证归档字节没有变化。

这些措施是应用层隔离与资源边界，不是 OS 沙箱。当前没有 network namespace、seccomp、Landlock、容器只读挂载或 cgroup 内存／CPU 硬限制；历史进程从操作系统视角仍可能访问其账号有权访问的文件和网络。因此候选仍限测试服，不具备生产 registry 资格，也不得描述为“网络／文件系统已沙箱化”。

## 覆盖审计状态

JSON 使用 `grandumi.replay_coverage_report.v2`，没有时间戳；输入内容与归档 catalog 不变时，条目顺序、条目哈希、报告哈希和 Markdown 字节均稳定。所有状态始终显式输出计数，包括 0。报告还逐 artifact 记录入口声明与实际握手结果。

| 稳定代码 | 含义 |
|---|---|
| `legacy` | 使用 legacy accepted-pairing adapter；不冒充当前可训练日志 |
| `missing_identity` | `match_start` 缺任一精确身份字段或 `replayRuntimeManifestHash` |
| `missing_checkpoint` | 身份与归档匹配且动作准备成功，但没有完整 checkpoint contract |
| `identity_mismatch` | artifactId 存在，但日志任一身份字段与归档不一致 |
| `artifact_not_archived` | 日志身份完整，但没有对应的已验证最终归档 |
| `preparation_ready` | 身份、artifact、动作磁带和 checkpoint contract 均通过，但本次没有得到完整重放成功证据 |
| `replay_verified` | 历史 DLL 完整重放并通过全部 checkpoint、终局、请求／响应哈希与 lineage 复核 |
| `replay_diverged` | 动作被拒绝、checkpoint／随机轨迹／公开状态／终局任一分歧；该局隔离 |
| `replay_timeout` | 稳定点或独立进程超过时限；整棵进程树已终止，该局隔离 |
| `replay_worker_failed` | 请求超限、异常退出或其他非分歧 worker 故障；该局隔离 |
| `invalid_log` | 其他结构、序号、动作配对或 checkpoint 契约错误 |

部署会另写 `grandumi.test_replay_artifact_candidates.v2`。它是测试服候选 catalog，不是 `ReplayArtifactRegistry`，并分别记录 worker 的 manifest 声明和真实握手结果，同时明确 `productionRegistryModified=false` 与生产登记 No-Go。

## 既有重放冻结规则

- `grandumi.matchlog.v1.accepted-self-contained.v2` 强制每条 accepted 自包含规范 `data`、`requestId` 和真实 `source`；requested 只用于相关性与篡改审计。rejected 不进入磁带，`source=system` 只推进重放而不成为真人标签。
- `grandumi.matchlog.v1.accepted-pairing.v1` 只接纳能唯一配对的历史 requested → accepted；v2 不回退旧语义。旧 `prompt_timeout` 缺完整 `chosen` 时整局隔离。
- checkpoint digest 属于对应 artifact。worker 只能核对日志期望，不能反向生成期望；恢复日志会写连续性停用标记，禁止拼接恢复前后的部分 checkpoint。
- checkpoint 行不持久化原始 GameState、账号、显示名、session、完整卡组、隐藏区、Prompt 私有候选或 replayHands。排队成功不等于落盘成功，缺行最终仍由完整契约 fail closed。
- dispatcher 会复算 response 规范哈希，并核对 source、prepared、tape、contract、registry、artifact、worker、request 和 replay lineage；超时和取消都只返回整局隔离，不返回部分样本。

## 仍然 No-Go

- `Training/Artifacts/replay-artifact-registry.v1.json` 仍为空。本阶段没有把测试服候选写入生产 registry。
- v2 独立进程 replay worker 已实现并通过本地归档 DLL 真重放测试；但本地 fixture 或本地生成日志不是服务器持久证据。只有测试服部署后审计报告中的实际 `replay_verified` 条目才能证明对应服务器日志通过，若没有新 checkpoint 日志则数量必须如实为 0。
- worker 尚无 OS 级网络／文件系统沙箱及 CPU／内存硬隔离，生产 registry 资格继续为 No-Go；不能把“独立进程 + 清理环境”表述为安全沙箱。
- 代码完成不等于服务器已产生归档或覆盖报告；只有本提交后续真实部署测试服并运行命令，服务器持久路径才会出现证据。没有新 checkpoint 日志时报告必须如实为 0。
- 测试服运行中另行激活或新增规则热更新包不会自动创建新归档；这类新身份会在审计中成为 `artifact_not_archived`。下一阶段必须把规则激活与同样的不可变归档门禁绑定后，才可允许其进入 worker。
- 当前归档仅在测试服本机持久路径可取回，尚未建立异机冗余、保留期／容量治理和灾备恢复演练。
- 仅有本地测试日志、握手、覆盖报告或合成模型，均不能证明已有可训练的真实玩家数据。以目标批次导出和复验的实际结果为准。
