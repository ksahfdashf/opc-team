# 验证记录与边界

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
