# 验证记录与边界

## 1.2.1 MIT 与 Friday 发布信息

日期：2026-12-07（Asia/Shanghai）。用户明确选择 MIT，版权署名和公开发布者名称均为 Friday。

- 根许可证为完整 MIT 正文，版权行是 Copyright (c) 2026 Friday；package 与两份插件清单统一 MIT/Friday/1.2.1，保留 private:true 防止误发 npm。
- 固定 Agent Plugins Schema 保持原 Apache-2.0；补充完整许可与 [第三方说明](../THIRD_PARTY_NOTICES.md)，未修改固定 Schema 内容或摘要。开发依赖不进入插件 ZIP。
- 本轮修改许可、发布元数据、文档及相关分发验证，不修改插件运行功能；不会把 1.2.0 全量回归记成本轮新执行。
- README 与当前发布说明采用新许可和署名；原 UNLICENSED 说明仅作为明确历史记录保留，不给旧包改写授权或摘要。

本轮机器证据使用新的路径，结果以实际退出码、passed/success、counts 和源码稳定性为准：

| 检查 | 证据 |
| --- | --- |
| 结构、固定 Schema、文档、公共提交与 Codex profile | `test-results/opensource121-20261207-validation.json` |
| 许可／元数据／打包／文档与报告工具定向测试 | `test-results/opensource121-20261207-tests.json` 及事件日志 |
| 实际 ZIP、完整 MIT、发布者与第三方排除边界 | `test-results/opensource121-20261207-artifacts.json` |
| 本地开源准备汇总 | `test-results/opensource121-20261207-summary.json` |

本地公共提交检查不等于官方身份验证或审核通过。本轮不更改 GitHub 可见性，不创建远端 Release，不安装到真实 CODEX_HOME；私密支持渠道、远端 CI、macOS 实机和桌面业务验收按真实状态分别记录。

## 1.2.0 对齐工具 3.7.0

日期：2026-12-05（Asia/Shanghai）。本轮为增量功能迁移，交付范围为本地插件源码与构建包。内容、兼容规则及来源分类见 [对齐说明](UPSTREAM-370-20261205.md)。

- 接入 task 绑定的转播义务、公开事件队列、阶段及交付门禁；旧未配置任务保持兼容，legacy 声明不提升为 verified。
- 保留插件路径、系统命令定位、进程清理、批准保护、退回后新 CHECK 与质量初始化锁等独立修复。
- 独立代码审查的确定性复现推动补齐逐公开事件来源与受控派工完整绑定核对；手工事件、假展示姓名和错误 dispatchId 在发布前拒绝。
- 独立技能前向评估读取真实技能处理只读既有任务，正确区分 review 豁免与未完成转播；13 个夹具文件的内容及 mtime 均保持不变。

本轮使用新的机器报告，不覆盖旧结果；最终通过与否须同时核对 executed、success、退出码、counts、失败/跳过和 sourceStable：

| 范围 | 当前报告路径 |
| --- | --- |
| Windows / Node 24 完整回归 | `test-results/relay370-20261205-node24-full.json` 与事件日志 |
| Windows / Node 22 新增功能与平台兼容定向回归 | `test-results/relay370-20261205-node22-targeted.json`，不称为 Node 22 全量 |
| 结构、固定 Schema、文档、技能格式与上游审计 | `test-results/relay370-20261205-validation-final.json` |
| 独立技能只读评估 | `test-results/relay370-20261205-skill-forward.json` |
| 本地原生 CLI 隔离安装、体检与卸载 | `test-results/relay370-20261205-cli-lifecycle.json` |
| 构建与独立 ZIP 核对 | `test-results/relay370-20261205-artifacts.json` |

严格模式测试使用 synthetic host，本包没有原生 Codex 适配器。没有本轮 macOS 实机、远端 CI、桌面真实业务、原生自动投递、界面显示或用户已读的通过证据。常规校验与公共提交条件分开；UNLICENSED 和发布者身份待填状态保持，不能把本轮功能验证解释为公开发布就绪。

## 1.1.1 Codex 与 GitHub 补充

日期：2026-11-30。本轮为本地开发补充，实施基线 bc94122b398e49020ea7d7b3a4b37c1cc0c3ab76；范围和验收追溯见 [实施记录](COMPLIANCE-IMPLEMENTATION-20261130.md)。用户明确保留 UNLICENSED，发布者名称待用户另行填写，私密联系尚未建立，详见 [公开准备状态](PUBLICATION-READINESS.md)。

已实际执行的分层检查：基础结构通过，36 个包输入、2 个技能、71 条包内链接；固定官方 portable Schema 通过，8 个非法清单负例全部被拒绝；文档检查通过，29 文件、162 条本地链接、33 个锚点。公共提交入口实际退出 1，仅缺 compatibility.author.name 以及 selected／compatibility 的 interface.developerName；Codex profile 退出 1，缺 compatibility.author.name。这是用户留待填写身份的真实阻断，不是公共就绪通过。初次证据保存在 test-results/compliance-validation-20261130.json。

首轮 Windows／Node 24.18.0 全量实际为 283 项：276 通过、1 失败、6 跳过，sourceStable=true，耗时 272142ms；报告与事件日志为 test-results/compliance-node24-20261130.json／.jsonl。失败是当前 provenance.pluginVersion 测试仍写死 1.1.0，实际源码版本已正确为 1.1.1。首轮报告保留，不覆盖、不改成通过。6 项跳过为 2 项本机文件符号链接权限不足和 4 项 macOS／POSIX 专属检查。

独立 QA 发现并闭环两项：

- QA-COMP-001：严格 SVG 校验曾接受无命名空间、缺路径参数和非数值属性。已要求正确 xmlns、完整有限数值和受控 M/L/H/V/Z 线性路径；复杂曲线／弧等本包不用的语法明确拒绝。原 QA 原上下文以 13 负例和 2 正例独立复验通过，原始三例全部拒绝；真实图标字节未改动。
- QA-COMP-002：仅将当前 pluginVersion 断言改为读取 VERSION，保留 3.6.0／3.6.1 来源及摘要断言；原 QA 独立执行对应单项，1/1 通过。工程修复后 submission＋upstream 定向 25/25 通过。

最终集中回归、兼容性、校验和产物检查使用新的机器报告：

- test-results/compliance-final-node24-20261130.json 与 .jsonl：最终完整回归，以实际 success、counts、sourceStable、失败和跳过为准。
- test-results/compliance-final-node22-targeted-20261130.json 与 .jsonl：最低支持主版本的定向兼容检查，不能冒称 Node 22 全量。
- test-results/compliance-final-validation-20261130.json：最终分层检查及构建／打包命令的实际结果。
- test-results/compliance-artifacts-20261130.json：独立原生 tar 解包、源码／构建／ZIP 字节和清单摘要、旧 ZIP／侧车、许可证及历史 provenance 的核对。

上述路径由真实执行生成；报告不存在、失败或来源不稳定时不能视为通过。本页保留首轮失败和修复经过，不预填最终机器结果。最终 ZIP 目标为 dist/opc-team-1.1.1.zip；需按实际产物报告核对字节和 SHA-256。报告和 dist 均被 Git 忽略，不进入插件源码包。

本轮没有 Desktop 干净安装、macOS 实机、真实多代理业务验收、远端 CI、私密报告入口启用、平台身份验证、官方扫描、审核或发布的通过证据；CLI、离线回归、Schema 和 ZIP 均不能代替这些事实。

## 1.1.0 与基础 3.6.1 对齐

1.1.0 的变更、维护审计入口与验证层次见 [本轮对齐说明](UPSTREAM-361-20261130.md)。本版本使用新的 test-results/upstream361-20261130-* 报告路径保存实际结果，不覆盖下面的历史证据；测试数量、跳过、源码摘要和产物摘要均以对应新报告为准。

结构、固定 Schema、文档链接、Node 回归、真实本地 CLI 合成集成与 ZIP 核验是不同检查。临时夹具中的身份、评审和批准不代表真实模型业务；Windows、macOS、Node 版本、桌面与远端 CI 均分别报告，未执行不填通过。

## 历史记录

2026-11-29 的可靠性修复、持续集成增强与复查方法见 [可靠性修复记录](RELIABILITY-20261129.md)。下文保留 2026-11-28 的历史执行证据；其测试数量、源码摘要和 ZIP 摘要对应当时版本，不代表修复后的当前产物。新的执行报告使用不同路径保存，不覆盖历史报告。

日期：2026-11-28（Asia/Shanghai）。插件版本：1.0.0；运行核心源自 Codex OPC Tool 3.6.0，并进行了插件作用域与跨平台适配。

## 已实际执行

| 检查 | 结果 | 本地生成证据 |
| --- | --- | --- |
| Windows / Node 24.18.0 完整复查 | 193 项，188 通过、5 跳过、0 失败；退出 0，sourceStable=true | test-results/recheck-windows-node24.json |
| Windows / Node 22.23.5 完整复查 | 193 项，188 通过、5 跳过、0 失败；退出 0，sourceStable=true | test-results/recheck-windows-node22.json |
| 官方 portable manifest JSON Schema | Ajv 8.17.1、draft 2020-12、strict 校验通过，4 个非法清单对照均被拒绝 | test-results/recheck-official-schema.json |
| 结构与发布卫生检查 | 34 个白名单文件、2 个技能、61 个本地链接通过 | test-results/recheck-artifacts.json |
| 技能格式 | opc-team 与 opc-setup 均通过官方 skill-creator quick_validate.py，Python 使用 UTF-8 模式读取包文件 | test-results/recheck-skill-format-utf8.json |
| 白名单构建 | 34 个输入文件与构建摘要全部匹配 | dist/opc-team/BUILD-MANIFEST.json |
| ZIP 实际检查 | Python 标准库 zipfile 独立核对源文件、清单、构建与 ZIP 全哈希一致；35 个条目，CRC 与 SHA 侧车通过，无测试夹带 | test-results/independent-package-final-20261128.json |
| Windows 原生 Codex CLI | 0.171.0-alpha.13.2 的隔离安装成功，两技能 enabled=true、errors=[]，缓存中的 default_prompt 已更新 | test-results/independent-host-0171-final-20261128.json |
| 插件技能实际注入 | 0.144.6 与当前 0.171.0-alpha.13.2 的真实 CLI 对本地 mock 请求均确认：完整限定名注入对应技能，裸名没有注入 | test-results/independent-structure-audit-20261128.json |

完整回归包含迁移核心、插件结构/构建/ZIP、真实事件报告、历史证据保护与平台测试。5 项跳过分别是本机缺少文件符号链接权限的 2 项，以及真实 macOS/POSIX 专属的 3 项；没有将跳过算作通过。目录 junction 防越界、Windows 子孙进程回收及无关进程保留用例实际执行。

两种 Node 版本的最终报告均覆盖 61 个源码文件。Node 22 为从 Node 官方分发下载、按官方 SHASUMS256 核对后使用的隔离运行时；未全局安装。其下载证据位于 test-results/audit-tools/node22/DOWNLOAD-VERIFICATION.json。Schema 使用从官方地址取回的完整内容作校验，OpenAI 扩展字段语义与市场配置另由实际 CLI 加载验证；开发体检依赖均在被忽略的 audit-tools 内，不进入发布包。

2026-11-28 留存的 ZIP 为 309571 字节，SHA-256：

```text
425b809038d0945562c62e1937bd8184c1c950de3c64fe07459f65e491ebfbdf
```

## Codex 安装回环

实际运行均使用独立临时 CODEX_HOME，未使用真实账号调用模型或真实业务服务：

1. 添加本地市场并由 Codex 正确认出 opc-team@opc-team-marketplace 1.0.0。
2. 安装到临时插件缓存，33 个插件源文件逐一与缓存副本比对一致。
3. 从缓存运行 doctor，runtimeReady=true。
4. 卸载插件并移除临时市场，合成业务项目的 .opc 记录仍然保留。
5. 实际全局 config.toml 与 AGENTS.md 的保护摘要保持不变；临时目录已清理。

此回环证明 Windows 原生 CLI 的本地市场识别、缓存安装和卸载能力，不代表已在桌面界面新聊天执行完整业务工作流，也不证明真实独立评审或业务验收完成。

## 独立审查与修复

前次审查的两项问题已修复并复验：

- Windows 系统命令遮蔽：powershell/taskkill 绑定经已加载 ntdll.dll 所属根交叉校验的系统绝对路径。原无害同名夹具置于 CWD/PATH 首位后不再执行；伪造或缺失 SystemRoot 保守返回 unknown。
- Darwin 时区比较：ps 固定可信 /bin/ps，子进程 LC_ALL=C、TZ=UTC，使用 darwin-utc-v2 编码。存活 PID 的旧格式不被误当复用；Windows 宿主的定向语义测试通过。此结论不是 Mac 实机执行结果。

两份技能还由独立代理检查首次设置、只读状态和关闭团队后继续既有批准修复三种请求；其动作边界与显式入口一致，未实际开启团队或建业务档案。

本次“检查生成的插件是否正确”又由运行时、结构与工作流三个独立审查方向发现并关闭 3 项 P2：

- Windows 等价路径覆盖误报与重复快照：先规范化快照路径再去重；coverage 以项目路径解析后比较。修复前新增回归 2 通过、4 失败，修复后 6/6 通过；原审查者独立确认反斜杠、./、父段别名通过，不同文件与越界路径仍拒绝，旧账本与历史证据不改写。
- 插件裸名入口：README、两份 YAML default_prompt、主技能和 setup 的主动调用均改为 `$opc-team:opc-team` / `$opc-team:opc-setup`。原审查者用真实 CLI 的本地 mock 请求及新隔离缓存复核，不把模拟模型响应当业务验收。
- 旧全局自动路由迁移缺口：README 增加手工迁移说明，setup 只读检查生效 AGENTS 与实际加载来源，冲突时明确“路由未就绪”。原审查者已复核说明闭环；真实全局 AGENTS 仍保留旧固定路由，未替用户迁移，当前机器不因此自动变为路由就绪。

源码中的这 3 项缺陷均已由原审查者复核关闭。此前 ZIP 已按原摘要保存在 test-results/previous-package，当前 dist 中为修复后重建产物；旧报告保留作历史证据。

## 尚未执行

- macOS 实机上的路径、/bin/ps、跨时区活 PID 指纹和 POSIX 忽略 TERM 的孙进程回收。对应测试已加入，等待 macOS CI。
- macOS 的 Node 22/24 组合与 GitHub Actions 远端运行。Windows 的 Node 22/24 已在本次复查执行。
- 桌面界面中的首次设置交互、旧全局路由实际迁移、真实多人业务流程与生产验收；CLI app-server 的技能加载检查不能替代这些步骤。
- GitHub 提交、推送、版本发布及官方公共目录审核。

生成报告在被 Git 忽略的 test-results/，不会作为机器快照发布；远端运行后从 GitHub Actions artifacts 查看对应报告。源码与包校验、单测、CLI 安装、桌面加载和真实业务验证是不同事实，不能互相替代。原工具目录、既有全局安装和本会话开关保持不变。
