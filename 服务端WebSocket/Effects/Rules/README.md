# 卡牌效果热更新规则包

## 新增卡号、修改资料或替换效果

安装支持此功能的服务端和网页基线后，版本接口返回 `cardCatalogSchema: 1`。在 E 盘生成单卡包时，增加 `--metadata 卡牌数据/ST37.json` 即可随包提供该卡的完整资料。新卡与已收录卡使用相同入口。需要改效果时，一起提供完整的 `--definition` 或 `--plugin`，需要换图时提供 `--image` 和 `--art`。同一个包里的数据、效果和图片随一次激活生效。新版效果会整体替换该卡继承的 DSL 和手写实现，旧格式的效果包仍按原语义加载。

基础卡表及其摘要保留在引擎归档中。单卡资料存入归档内的规则包，规则摘要覆盖资料及其继承链。房间、赛事与重放从锁定的规则对象查找卡号，图鉴与组卡按内容版本加载同一批资料。可通过 `/backend/version?catalog=<内容版本>` 核对运行节点已加载的增量卡表。

测试服继续使用下方准备和激活命令。正式服在当次发布获得授权后，在活动节点运行同一工具，显式选择环境：

```sh
python3 ops/server/test-card-content.py --environment production prepare /受控包目录
python3 ops/server/test-card-content.py --environment production activate <目标内容版本> <预期当前版本>
```

正式配置读取活动槽及其后端端口，复核节点标识，和正式切槽共用锁。首次修改卡牌时，工具校验运行基线并在正式服独立目录建立重放归档。回退时将上一版作为目标，当前活动版本作为预期值。完成后核对外网版本、变更资料、新局结算和旧局版本。

## 测试服整套内容的在线发布

初始化卡牌内容服务以后，测试服用不可变清单把卡效和图集共同锁在房间里。测试服的 `/backend/version` 返回活动的 `contentRelease`、`activeRuleset`、`artifactId`、`artManifest` 和引擎提交号。玩家在对局内打开“反馈”可看到本局卡牌版本的前缀，服务端在反馈的 `authority.room.contentRelease`、建局日志以及对局快照中记录完整标识。

1. 记录测试服当前的 `commit` 和 `contentRelease`。从已审查的源码打包单卡的完整 DSL 定义，或提供已针对该引擎编译的单卡插件。同一包可带图，也可只带图。运行以下示例时，将占位符替换为实际值，本地输出目录使用项目的 E 盘临时目录。

   ```text
   node opcgpro-web/scripts/build-card-hotfix.mjs --out <新目录> --engine <引擎提交> --expected <当前内容版本> --card ST01-001 --description "修订领袖目标提示" --definition <定义源文件>
   ```

   手写卡效使用 `--plugin <DLL>`。换图使用 `--image <原图> --art /cards/st01/ST01-001.png`。逻辑路径保留旧卡组选择，增加异画时使用该卡独立的新路径。缩略图、详情图、原图回退与三档图鉴图都会从同一原图生成。

2. 将完整输出目录通过有权执行测试服发布的运维通道传到测试机。仅接收受信构建的插件。以下命令读取测试节点本地目录，操作与常规测试服部署互斥。准备阶段生成或复用独立重放归档，校验工件，登记内容清单，返回 `cc-` 开头的版本号。

   ```sh
   python3 /opt/grandumi-test/ops/server/test-card-content.py prepare <包目录>
   python3 /opt/grandumi-test/ops/server/test-card-content.py activate <新版> <预期当前版本>
   ```

3. 在测试服“卡牌内容热更新与回退”面板也可选择已登记版本，查看各版本占用的房间数。回退使用同一个激活命令，把目标设为发布前保存的版本。每次激活后读取测试服外网版本入口，并打开房间快照核对本局版本。
4. 测试服演练使用 `node tools/verify-test-card-hot-update.mjs <基线> <卡效版> <卡效加卡图版>`。从 ST01-001 基线定义复制一份验收夹具，修改选择提示，并临时将 `AttachDon.from` 从 `rest` 改成 `active`。两个修订包都使用这个夹具，后一个包另含正画。测试会比较开局领袖实际获得的咚数、每回合一次的结算标记及原连接。夹具仅用于验收，结束后恢复基线。测试账号为 test07 至 test14，开始前确认空闲，密码通过环境变量 `GRANDUMI_SMOKE_PASSWORD` 提供。

测试节点的 `Rulesets` 是完整部署的归档基线。运行中的卡效发布从已验证归档载入规则，图集与版本指针保存在同级的 `CardContent`。新引擎构建有独立的基线指针，完整发布前应把已核准的卡效与卡图修订合回权威源码及资源，并核对旧房间的恢复兼容性。以下是规则包的底层格式。

这套机制用于在不排空对局、不重启服务端的情况下修复单卡效果。每个房间创建时都会锁定一个不可变的 `rulesetId`：激活新版后，旧房间继续使用旧对象，新房间才读取新版；旧房间结束时，双方会收到“卡牌效果已更新，将从下一局开始生效”的提示。

## 规则包目录

完整部署使用玩家 SQLite 数据库同级的 `Rulesets/<规则版本 ID>/` 作为基线。在线准备工具会在独立归档中按相同格式生成增量目录。

一个只覆盖 DSL 卡效的规则包示例：

```text
Rulesets/
  hotfix-2026.08.17.1/
    manifest.json
    definitions/
      fixes.json
```

`manifest.json`：

```json
{
  "id": "hotfix-2026.08.17.1",
  "baseRulesetId": "builtin-当前构建提交号",
  "description": "修复 OP15-003 的登场效果",
  "definitionsDirectory": "definitions",
  "assemblies": [],
  "changedCards": ["OP15-003"]
}
```

`definitions/fixes.json` 使用与 `Effects/Definitions/*.json` 相同的结构，只需包含要覆盖的卡号。解析器会先复制基础规则，再按卡号整体替换定义。

## 手写 C# 卡效插件

DSL 无法表达时，可以编译一个引用当前 `GrandUMIServer.dll` 的类库，并在其中提供带无参构造函数的 `IScriptedEffect` 实现：

```csharp
using GrandUMI.Effects;

public sealed class Op15003Hotfix : IScriptedEffect
{
    public string CardNumber => "OP15-003";
    public bool HandlesTrigger(EffectTrigger trigger) => trigger == EffectTrigger.OnEnterField;

    public async Task Resolve(EffectContext ctx)
    {
        // 在这里实现修复后的效果。
        await Task.CompletedTask;
    }
}
```

把编译产物放进规则包并填写程序集相对路径：

```json
{
  "id": "hotfix-2026.08.17.2",
  "baseRulesetId": "hotfix-2026.08.17.1",
  "description": "修复 OP15-003 的复杂交互",
  "assemblies": ["plugins/CardEffectHotfix.dll"],
  "changedCards": ["OP15-003"]
}
```

插件程序集内同一卡号只能有一个实现；重复注册会拒绝加载。插件依赖应随 DLL 放在同目录，服务端核心程序集由加载器绑定到当前进程版本。

## 版本定位

玩家在对局中按 F 打开反馈窗口，即可看到本局卡牌版本的前缀。悬停可看到完整版本号。排查时通过房间号查建局记录中的 `contentRelease`、`rulesetId` 和 `artManifest`；服务端反馈证据也记录这三个值。大厅的 `/backend/version` 返回当前新局会采用的版本。

已发布的清单、图集、图片和规则归档使用不可变地址。重启恢复时会核对建局记录，保留活动局和历史回放仍引用的版本。

## 能力边界

本机制适合修改 DSL 定义或单卡 `IScriptedEffect`。如果修复需要改变 `EffectRuntime`、通用原子操作、对局状态结构、网络协议或数据库结构，仍属于服务端核心发布，不能伪装成卡效插件热更；这类改动应按正常测试服验证和发布流程处理。
