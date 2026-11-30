# 开发与实现参考

本页面向维护 OPC Team 的开发人员，保留原有技术说明。普通用户请先阅读[首页使用步骤](../README.md)。

面向 Codex 的多代理软件协作插件，将需求分析、独立评审、方案确认、开发、测试与交付组织为可追溯的工作流。

你负责目标与关键决策，主代理负责协调产品、架构、工程和 QA 等真实子代理，在授权范围内推进实现、验证、修复与交付。每项需求都能关联到设计、改动文件、检查证据和最终验收结论。

插件由技能规则、Node.js 辅助脚本和 Codex 插件清单组成。模型、子代理、权限和并发能力由当前 Codex 宿主提供。安装后默认不启用团队模式，可选择仅用于一次任务，或在当前会话中持续启用。

## 目录

- [为什么使用 OPC Team](#为什么使用-opc-team)
- [功能特性](#功能特性)
- [环境要求](#环境要求)
- [安装](#安装)
- [快速开始](#快速开始)
- [会话控制](#会话控制)
- [工作流程](#工作流程)
- [任务记录与证据](#任务记录与证据)
- [实现组成](#实现组成)
- [统一展示与转播](#统一展示与转播)
- [能力与运行边界](#能力与运行边界)
- [验证状态](#验证状态)
- [开发](#开发)
- [目录结构](#目录结构)
- [文档](#文档)
- [贡献](#贡献)
- [许可证](#许可证)

## 为什么使用 OPC Team

在多模块开发中，需求、设计、代码和测试经常分散在不同上下文中。OPC Team 通过明确分工、方案版本绑定和验收追溯，帮助团队：

- 在编码前检查产品价值、实现可行性、兼容约束和测试风险。
- 将用户批准关联到具体方案，及时发现方案或评审依据变化。
- 将评审发现落实到需求、设计、代码或验证，并安排原评审人复核。
- 区分已实现、已测试、可体验与已发布，保留未验证事项。

适合跨模块功能、前后端协作、重要重构，以及需要保留评审与交付依据的任务。小范围修改应权衡流程成本：即使采用轻量档，新方案仍要求四岗独立评审；已有获批范围内的小修复不自动重开方案。

## 功能特性

- **真实独立评审**：产品、架构、工程与 QA 分别评估当前方案，保留发现、处置依据与原审复核。
- **明确方案批准**：默认先提交一个推荐方案，经用户确认后进入实现；方案版本、摘要与评审依据共同绑定批准记录。
- **自主推进交付**：获批后组织开发、测试、缺陷归因、修复复验和交付验收，重大范围变化再提交决策。
- **需求与证据追溯**：关联验收条件、设计、实际改动文件、检查结果及交付结论。
- **有界修订与返工**：分别记录审批前修订和实施返工，达到预算后保留问题并提出升级建议。
- **会话级控制**：支持单次调用、当前会话持续启用和只读状态查询，新会话默认关闭。
- **项目内归档**：任务数据保存在业务项目中，与插件安装目录分离，升级或卸载插件不删除项目档案。
- **统一公开展示**：开启期间所有助手回复保持标题与引用块样式，区分主持人说明与真实成员原文；按需提供名册、转播追溯、看板和静态 HTML 片段。

## 环境要求

| 组件 | 要求 |
| --- | --- |
| Codex | 支持插件与本地命令执行的 Codex CLI 或桌面客户端 |
| Node.js | 22 或更高版本 |
| 子代理 | 当前会话可创建真实独立子代理，用于团队评审与协作 |
| 操作系统 | 面向 Windows 与 macOS；各平台验证范围见 [验证记录](VALIDATION.md) |

插件运行核心与构建工具使用 Node.js 内置模块，无需安装运行依赖。完整 JSON Schema 校验使用隔离的开发依赖；参与开发时按[开发](#开发)章节准备，不会将这些依赖打入插件。

首次设置能够检查本地文件与 Node 环境；插件是否实际加载、当前会话是否支持独立子代理，仍需结合宿主提供的信息确认。

## 安装

### 从 GitHub 安装

在终端中添加插件市场并安装插件：

```sh
codex plugin marketplace add ksahfdashf/opc-team
codex plugin add opc-team@opc-team-marketplace
```

也可以在添加市场后，通过 Codex 的 `/plugins` 界面选择 **OPC Team 插件市场**，安装 **OPC 软件团队**。访问私有仓库时需要相应的读取权限。

### 从本地源码安装

在本仓库根目录执行：

```sh
codex plugin marketplace add .
codex plugin add opc-team@opc-team-marketplace
```

安装完成后开启新聊天，并运行首次设置。

### 旧版全局技能迁移

如果此前安装过同名的全局 `opc-team` 技能，请核对当前生效的全局或项目 `AGENTS.md`：

1. 使用完整技能名 `$opc-team:opc-setup`，检查插件实际来源及检测到的旧路由。
2. 如果开启口令仍固定指向 `$CODEX_HOME/skills/opc-team/SKILL.md` 等旧全局位置，审阅并手工迁移对应路由，使其与当前插件入口一致，同时保留其他指导。
3. 再次检查实际加载来源，确认后使用 `$opc-team:opc-team` 调用主技能。

`opc-setup` 只读报告冲突，不修改全局指导、配置或旧安装。显式选择插件不代表更高优先级的旧路由已失效。详见 [插件运行与数据边界](../plugins/opc-team/skills/opc-team/references/plugin-runtime.md)。

## 快速开始

### 1. 检查环境

在 Codex 聊天中输入：

```text
$opc-team:opc-setup
```

设置入口只读检查运行环境、插件来源和可确认的宿主能力，不启用团队模式。

如果检查发现运行条件缺失、旧路由冲突或宿主能力无法确认，先处理对应问题；体检成功仅代表其实际检查项通过。

### 2. 启用当前会话

```text
$opc-team:opc-team 开启本会话团队模式。为当前项目增加客户搜索功能，保留现有分页。
```

插件会组织独立评审并提交推荐方案。确认方案后，团队继续完成实现、测试、修复和交付。当前会话启用后，可直接描述后续软件需求。

开启模式本身不等于批准业务方案。默认等待你对当前方案明确确认后再实施；你明确要求只读、直接实施或跳过方案确认时，按实际授权范围执行。

### 3. 仅处理一次任务

```text
$opc-team:opc-team 分析当前项目的登录流程，给出改进方案，本次只做分析。
```

单次调用仅作用于当前任务，不持续开启会话模式。插件技能使用完整的 `插件名:技能名` 调用。

## 会话控制

在已加载 OPC Team 的聊天中使用以下指令：

| 指令 | 行为 |
| --- | --- |
| `开启本会话团队模式` | 后续软件任务采用团队工作流 |
| `团队模式状态` | 只读查询当前会话的开关状态 |
| `关闭团队模式` | 停止新的团队派工，安全收拢代理并保留已有产物 |

新会话默认关闭。用户明确指定的只读、直接实施、暂停或取消等范围优先于默认流程。

会话开关保留在当前聊天的指令与上下文中，不写共享开关文件，也不传播到其他聊天。关闭团队模式保留已有产物与业务授权，并终止此前的团队编排授权；如需暂停或取消业务任务，请明确说明。

开启确认、进度、普通问答与最终回复都遵守同一展示规则；关闭后恢复普通排版。只有开启口令或无业务任务的问答时，不为排版创建任务、名册、看板或转播台账。完整协议仅在 [meeting.md](../plugins/opc-team/skills/opc-team/references/meeting.md) 维护。

## 工作流程

```text
需求分析 → 独立评审 → 推荐方案 → 用户批准 → 开发实现 → QA 与修复复验 → 交付验收
```

主代理负责协调职责、处理评审发现并维护任务记录；子代理在明确的职责与文件范围内协作。交付结果包含实现内容、使用入口、验证结论及尚未验证的事项。

### 角色分工

| 角色 | 主要职责 |
| --- | --- |
| 交付负责人 | 组织协作、整合结论、维护任务与质量记录，核对最终交付入口和证据 |
| 产品 | 明确业务价值、功能范围、用户流程和验收条件 |
| 架构 | 评估可行性、接口与数据约定、兼容性和失败恢复 |
| 工程 | 沿用现有项目结构实现功能、自测并修复源码缺陷 |
| QA | 按验收条件检查功能、异常与回归，核对证据并复验修复 |

岗位说明用于指导宿主实际创建的通用代理。主持人与成员沿用当前会话稳定的中文姓名和编号，姓名须关联真实代理、上下文与来源记录；换任务不自动换名，新代理明确接替关系。

### 复核强度

| 档位 | 适用情况 | 新方案的评审要求 |
| --- | --- | --- |
| `light` | 局部、清楚、易回退的任务 | 产品、架构、工程、QA 各一位独立评审，精简文档与调度 |
| `standard` | 多模块功能、一般前后端交付 | 四岗各一位独立评审，明确实现归属、实际 QA 与交付验收 |
| `strict` | 关键数据、权限、重要契约或难回退变更 | 四岗各两位不同实际代理与上下文，按可用并发分批完成 |

负责人按风险选择强度；作者不得自审，首轮不预先传递其他评审人的结论。缺少真实独立代理能力时，应披露限制，不宣称正式独立评审门禁已通过。细则见 [方案评审](../plugins/opc-team/skills/opc-team/references/plan-review.md) 与 [质量协议](../plugins/opc-team/skills/opc-team/references/quality.md)。

## 任务记录与证据

任务记录位于业务项目的 `.opc/tasks/<task-id>/`，主要文件按任务模式、复核强度和实际阶段生成：

| 文件 | 用途 |
| --- | --- |
| `brief.md`、`requirements.md` | 任务背景、约束与稳定的验收条件 |
| `proposal.md`、`architecture.md` | 推荐方案、范围与设计约定 |
| `task.json` | 当前阶段、任务状态、方案版本与批准记录 |
| `plan-review.json` | 候选方案、独立评审、发现与原审复核记录 |
| `quality.json` | 验收项、设计、文件、检查证据与返工记录的关联 |
| `relay.json` | 按需建立的独立展示台账，关联公开源片段与主持人转播声明；不证明客户端送达 |
| `test-report.md`、`acceptance.md` | 实际验证结果、最终验收结论与未验证项 |

追溯关系示例：

```text
AC-001 验收条件
  → ARCH-001 设计约定
  → 实际改动文件
  → CHECK-001 检查证据
  → 最终验收结论
```

负责人单写任务和质量账本，成员只编辑明确分配的文件。查询状态、成员、历史或已有看板时只读现有记录。插件升级或卸载不删除这些项目档案；恢复任务时须重新核对代码、批准和实际运行情况。

## 实现组成

两个技能提供流程入口：`opc-team` 负责协作交付，`opc-setup` 负责只读设置与环境检查。主技能中的辅助模块按职责划分如下：

| 模块 | 作用 |
| --- | --- |
| `opc-state.cjs`、`opc-approval.cjs` | 任务状态、方案提交、批准意图与版本绑定 |
| `opc-plan-review.cjs` | 候选方案评审、问题处置、原审复核与修订预算 |
| `opc-quality.cjs`、`opc-quality-redaction.cjs` | 执行或登记实际检查、整理脱敏输出、维护证据与验收关联 |
| `opc-lock.cjs`、`opc-paths.cjs` | 并发锁、路径与文件边界检查 |
| `opc-roster.cjs` | 成员显示姓名、岗位及实际代理映射 |
| `opc-relay.cjs` | 无任务的主持人纯排版、任务内公开源登记、只读渲染及独立转播台账 |
| `opc-visibility.cjs`、`opc-speech.cjs` | 协作记录、看板与公开发言的静态展示 |
| `opc-doctor.cjs` | Node 环境、运行文件与本地访问条件检查 |

## 统一展示与转播

排版、编号、真实公开原文、身份核对和源文件变更的细则统一见 [meeting.md](../plugins/opc-team/skills/opc-team/references/meeting.md)，入口文档只链接此契约。成员实际发来的公开正文与主持人标题、外层引用包装分开保存；主持人自己的摘要使用主持人播报，不能借成员身份登记为原文。原生工具卡片和命令日志由宿主控制。

`opc-relay.cjs` 是本次实际加载的插件技能内的内部辅助模块。以该技能的真实绝对目录解析 `<skill-dir>` 并正确引用路径，不猜测缓存版本、不依赖基础工具原目录，也不向插件缓存写业务记录。六类 CLI 操作如下，均由负责人内部调用，用户无需输入：

```text
node <skill-dir>/scripts/opc-relay.cjs format --spec <已有本地host.json> --format markdown
node <skill-dir>/scripts/opc-relay.cjs record <taskDir> --spec <任务内spec.json>
node <skill-dir>/scripts/opc-relay.cjs render <taskDir> --id M-Q01 [--format json|markdown]
node <skill-dir>/scripts/opc-relay.cjs mark-relayed <taskDir> --id M-Q01 --render-hash <本次renderHash> [--message-id <宿主真实消息ID>]
node <skill-dir>/scripts/opc-relay.cjs show <taskDir>
node <skill-dir>/scripts/opc-relay.cjs check <taskDir>
```

模块导出纯函数 `formatHost(spec)`，无任务时直接返回主持人自身公开内容的 Markdown 和摘要，不创建目录、台账、锁或计数记录。`format` 读取已有本地输入文件后打印；不要仅为普通问答或状态查询创建 spec。姓名与编号的会话连续性由主持人维护，纯格式化不认证身份、不持久化计数、不做跨任务去重。

任务内 `record` 保存源文件/片段摘要并核对名册；`render/show/check` 只读现有任务，不生成目录、文件或锁，不刷新业务 updatedAt、内容与 mtime。`record/mark-relayed` 只维护独立 `relay.json` 与自身 `.opc-relay.lock`，不改 task/quality/plan-review、方案批准、返工预算或会话开关。它与会写出派生看板文件的 `opc-visibility.cjs render` 是不同操作。

`render` 返回 Markdown 与 renderHash，不自动登记已转播。主持人实际发到当前主聊天后，才用同一 renderHash 显式 `mark-relayed`；`host-registered` 只表示主持人声明，所有结果均为 `deliveryProof:false`。登记、渲染和显式标记都不证明客户端显示、消息送达或用户已读，宿主未提供消息 ID 时不编造；这些操作也不证明真实代理、独立审查、业务验收或发布已发生。

## 能力与运行边界

- **宿主能力**：真实派工由 Codex 的子代理工具完成；插件不增加模型权限、并发槽位或操作系统隔离能力。
- **调用方式**：辅助程序按调用运行；状态记录和展示本身不会启动常驻团队或后台服务。
- **命令执行**：质量助手支持运行本地检查命令并写入证据；检查预览只读，不是执行沙箱。实际运行仍须符合当前授权。
- **记录可信度**：版本、文件摘要与评审指纹用于发现过期或变化，不能认证真实用户或代理身份，也不能替代业务判断。
- **验证口径**：静态审查、单元测试、构建、接口、浏览器、真实业务与发布分别记录；脚本退出成功不代表业务已验收或应用已发布。

## 验证状态

仓库保留了 Windows / Node.js 22、24 的回归测试，以及 Windows 原生 Codex CLI 隔离安装、技能加载与卸载检查记录。详细执行日期、结果、跳过项和证据位置见 [验证记录与边界](VALIDATION.md)。

以下事项仍应分别验证，不能用已有本地记录代替：

- macOS 实机与相应 CI 组合的实际执行结果。
- 桌面客户端中的首次设置、旧全局路由迁移和完整真实多代理业务流程。
- 具体业务项目的运行、验收与生产发布。

仓库配置了 Windows/macOS × Node.js 22/24 的 CI 矩阵；配置存在不代表远端任务已运行通过。

## 开发

在仓库根目录运行：

```sh
# 首次开发或校验工具锁文件变化后，安装隔离的开发校验依赖
npm run prepare:validation

# 校验插件结构、完整官方 JSON Schema 和本地文档链接/锚点
npm run validate

# 执行回归测试
npm test

# 单独验证公开 CLI 的完整工具链（临时合成夹具，不调用模型）
npm run test:workflow

# 检查本地运行环境
npm run doctor

# 构建插件目录
npm run build

# 生成 ZIP 与 SHA-256 校验文件
npm run pack:plugin
```

如需保存测试报告，使用新的输出路径：

```sh
npm test -- --output test-results/local-run.json --log test-results/local-events.jsonl
```

构建目录为 `dist/opc-team/`，发布包及校验文件位于 `dist/`。测试报告和已有不同内容的发布包受到覆盖保护。

开发校验依赖固定在 `schemas/validator/package-lock.json`；安装时禁用生命周期脚本，使用被忽略的 `test-results/npm-cache/` 缓存，插件运行与分发不依赖这些目录。可用 `npm run validate:plugin`、`npm run validate:schema`、`npm run validate:docs` 分别检查各层。完整测试包含 Schema 回归，缺少开发依赖时会给出准备指引，不将缺失当作通过。

## 目录结构

```text
.agents/plugins/marketplace.json  插件市场入口
.github/workflows/ci.yml          Windows/macOS × Node 22/24 持续集成
plugins/opc-team/
  plugin.json                    标准插件清单
  .codex-plugin/plugin.json       Codex 兼容清单
  skills/
    opc-team/                    主工作流、角色说明与运行脚本
    opc-setup/                   首次设置与环境检查
scripts/                         校验、测试、构建与打包工具
tests/                           核心、插件与平台回归测试
schemas/                         固定官方 Schema、来源摘要与隔离开发工具锁文件
docs/                            验证记录与发布文档
dist/                            本地构建目录、ZIP 与校验文件
```

## 文档

- [主技能说明](../plugins/opc-team/skills/opc-team/SKILL.md)
- [首次设置](../plugins/opc-team/skills/opc-setup/SKILL.md)
- [工作流与审批](../plugins/opc-team/skills/opc-team/references/workflow.md)
- [候选方案与独立评审](../plugins/opc-team/skills/opc-team/references/plan-review.md)
- [岗位说明](../plugins/opc-team/skills/opc-team/references/roles.md)
- [质量与验收](../plugins/opc-team/skills/opc-team/references/quality.md)
- [统一展示与真实转播](../plugins/opc-team/skills/opc-team/references/meeting.md)
- [插件运行与数据边界](../plugins/opc-team/skills/opc-team/references/plugin-runtime.md)
- [验证记录](VALIDATION.md)
- [可靠性修复与复查方法](RELIABILITY-20261129.md)
- [发布说明](RELEASING.md)

## 贡献

欢迎通过 Issue 提交问题、使用反馈和功能建议，通过 Pull Request 提交改进。

- 问题报告请包含操作系统、Node.js 与 Codex 版本、复现步骤及脱敏后的日志。
- 功能或行为变更请补充相应测试与文档。
- 提交前运行 `npm run validate` 和 `npm test`。
- 请勿提交访问令牌、账号信息、个人路径或业务项目数据。

## 上游基线核对

插件保留原始 3.6.0 导入历史，并在 provenance 的 reviewedUpstream 中独立记录已审查的 3.6.1 基线和移植分类。运行插件无需上游目录；维护时可显式指定源根执行只读审计：

~~~sh
npm run audit:upstream -- --source <upstream-project-root>
~~~

源根是包含 VERSION 和 skill/opc-team 的基础工具项目目录。命令核对版本、受审文件摘要与登记的插件适配，缺失、漂移和未登记差异返回非零；不会写上游、安装插件或修改全局路由。插件最终字节仍以 BUILD-MANIFEST 和 ZIP 校验为准。详见 [3.6.1 对齐说明](UPSTREAM-361-20261130.md)。

## 许可证

当前许可证状态为 `UNLICENSED`，尚未选择开源许可证。使用、修改或再分发本项目代码须取得相应权利人的授权，具体说明见 [LICENSE](../LICENSE)。
