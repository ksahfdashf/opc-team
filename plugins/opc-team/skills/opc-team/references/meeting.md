# OPC 全会话统一展示与真实转播

本协议是统一排版、真实转播与 relay 留痕契约的唯一维护位置。当前会话明确开启团队期间覆盖所有助手面向用户的发言；单次 OPC 授权只覆盖相应任务，不持久开启会话。展示约定不批准业务方案、不改变既有业务授权，也不影响其他聊天。

## 0. 开启即生效的统一排版

从开启确认起，成员介绍、主持人进度、普通问答、状态、问题转交、方案汇总、最终答复，以及论证、设计、实施、QA、修复、复验、验收和交付阶段的成员发言，全部采用同一视觉结构：标题独占一行，空一行，正文完整放入 Markdown `>` 引用块。原生工具卡片和正常命令日志由宿主原样显示，不伪装成岗位讨论，也不承诺改造客户端。

成员真实公开原文：

~~~markdown
主持人转播｜林知远·QA·M-Q01

> 已完成约定范围的检查，发现一项需要工程复验的问题。
>
> - 事实：这里保留该成员实际提供的公开原文。
> - 后续：问题已实际转交，对方尚未回应。
~~~

主持人自己的说明：

~~~markdown
主持人播报｜周予安·交付负责人·M-D01

> 团队模式已在本会话开启。我会按当前授权继续处理。
>
> 接下来的普通问答仍采用此排版，不因此启动新业务任务。
~~~

以上姓名、编号和正文仅为格式示例，不是已发生的派工、测试或实际发言。主持人的摘要、判断和汇总使用“主持人播报”，不能冒用成员的“主持人转播”标题。两类发言的正文段落、空行、列表、表格和围栏代码每行都放在 `>` 内，保留 Markdown 的相对缩进与嵌套。

主持人与成员均优先沿用当前会话已确定的稳定中文姓名及实际代理/上下文映射，同一代理兼岗仍用同一姓名。编号采用 `M-<岗位字母><递增序号>`：主持人 `M-D01`，产品/架构/工程/QA/交付成员分别可用 `M-P01`、`M-A01`、`M-E01`、`M-Q01`、`M-L01`。各前缀计数保留在会话上下文，续接时延续，不在每轮重新随机；已有编号体系优先保持稳定映射且不重复。姓名分配细则见 [identity.md](identity.md)。

编号连续性由主持人依据当前会话维护。纯 `formatHost`/`format` 只排版，不认证身份、不持久化计数，也不自动进行会话或跨任务去重；格式化成功不代表编号已登记。

只有开启指令而没有业务需求时，按主持人播报格式简短确认，不派工、不建档。无业务任务的普通问答只排版；“团队模式状态”、成员及历史查询全程只读，开启期间也用相同排版，不写 relay、不更新时间、不为展示创建任务或全局开关。关闭团队模式后恢复普通排版；关闭确认可用普通文字，明确停止团队展示及新的团队派工，保留产物和既有业务授权。

## 1. 开场与真实评估

主持人简短说明议题和实际安排的职责。各岗位依据共同事实独立完成首轮分析，提供面向老板的公开发言；按实际槽位并行或分批，不虚构人数、派工或独立性。新方案 light/standard 四岗各一位不同实际代理及上下文，strict 每岗两位；方案作者排除，公开姓名不代替运行时来源。严格独立首稿齐备前不向其他评估者提供结论。

## 2. 主聊天逐条转播

收到真实公开发言后尽快在当前主聊天单独呈现，按第 0 节使用“主持人转播｜姓名·岗位·编号”标题、空行与引用块，身份与来源保持固定，适用于所有阶段。使用实际收到的可公开原文，必要裁剪/脱敏须明确标注且不改变立场；缺少公开原文时实际向源代理请求，不把主持人的改写或内部支撑材料冒充成员原话。只展示观点、依据、建议、风险和问答，不展示原始隐藏推理。不要等最终方案完成后拼出假对话，也不要替未回应者写台词。

源公开正文与聊天包装分离：源文件保存实际收到的公开原始正文，`source.startLine/endLine` 只选择该正文，不包含主持人标题、外层展示引用标记或非公开支撑材料；不要把已排好的整张“标题＋>”消息再次传给 renderer。原正文自身的引用符、嵌套代码/列表及缩进应原样保留，不能无差别删除 `>`。如果只有整张展示消息而没有可确认的原始正文，请源代理提供单独公开原文；只读/不落盘时在会话中清楚分开正文与包装即可。

按 identity.md 沿用稳定中文姓名、岗位和实际代理映射，兼岗沿用同一姓名。成员介绍、转播、名册和可选静态发言片段只用文字，不展示头像、人物图片链接、占位徽章或表情头像，不调用图像生成工具。原生应用或工具卡片由客户端控制，不声称改变它们或过去的消息；静态片段不能冒充实时消息。

## 3. 真正的交叉问答

有影响范围、体验、可行性、成本边界或验收的具体问题时，实际发给对应代理；回应返回后由主持人转播并交回原提问者，取得已解决/部分解决/未解决及方案影响的反馈。正式方案问题由责任方实际修订后，必须交原评审人及同一上下文用新报告复核，主持人不能代签。未回应不等于同意，无实质分歧如实说明，不为形式强造争执、拒绝配额或全员共识。

## 4. 拍板与交付

老板插话或补充约束时，主持人实际通知相关岗位并组织回应，无需老板手动选人或逐阶段发令。按 [plan-review.md](plan-review.md) 完成候选绑定、独立评审与原审人复核后，才给包含范围、体验、取舍、风险、验收和新项目建议目录的推荐方案。blocking/major 未解决不得带入可拍板卡；minor 也有原评审人书面处置。候选变化后全部岗位重认当前报告；问题持续时最多三次纠正修订，第四次升级并停止自动重试。默认等老板明确批准当前版本再详细设计、开发、QA、修复复验和交付验收；已批准范围内自主推进。

## 5. 留痕与边界

转播须保留实际作者、发言编号及源消息/报告映射。允许落盘且实际采用团队协作的新任务，必须按第 7 节在首次派工前启用审计；第 6 节仅保留 legacy 排版和声明兼容。无任务、只读查询或用户禁止落盘时，仅在当前会话保留映射。正式评审还核对当前候选与报告摘要；指纹不是身份或独立思考证明。主持人转播不等于原生子代理直接向主时间线发信，不能宣称已实现客户端原生多人群聊。看板/方案对比辅助复盘，不代替真实问答。没有独立代理能力时披露有限分析，不能宣称正式门禁已过；用户要求不落盘时标注未持久化、无机械门禁结果。查询历史、状态或成员全程只读，不建档、不派工、不更新时间、不产生批准。

## 6. legacy 转播留痕与排版兼容

`opc-relay.cjs` 自包含于本次实际加载的插件技能目录，路径解析见 [plugin-runtime.md](plugin-runtime.md)。它不依赖基础工具原目录或旧全局安装。`format`、`record`、`render`、`mark-relayed`、`show`、`check` 六类操作继续兼容已有 `relay.json` 的源发言、排版和主持人声明；它不核对全员义务，不能替代第 7 节的新任务审计或充当 `verified` 证据，不接入方案批准或质量硬门禁，也不启动真实代理。不得为运行它给无任务会话建档。

任务内 spec 是已有任务中的 JSON 文件，包含 `id`、`phase`、`kind`、`origin`、`agentId`、`name`、`role`、`public:true` 及 `source:{file,startLine,endLine}`；source 指向第 2 节定义的真实公开原始正文文件与行区间。`public:true` 只是调用方对公开片段的声明，不认证身份或内容适宜性；脱敏须在准备源公开正文时完成并如实标注。

`origin=member` 使用主持人转播标题，kind 为 `review/attribution/handoff/recheck/acceptance`；`origin=host` 使用主持人播报标题，还须 `hostAgentId=agentId`、`role=director`，并可使用 `progress/summary/opening/answer`。主持人自己的段落必须登记为 host，不借成员 agentId 冒称原文。没有名册时显式提供 `identitySource=reported`，表示负责人声明；已有名册时由助手交叉核对，不修改身份绕过冲突。姓名及编号仍优先沿用当前会话上下文。

~~~text
node <skill-dir>/scripts/opc-relay.cjs record <taskDir> --spec <任务内spec.json>
node <skill-dir>/scripts/opc-relay.cjs render <taskDir> --id M-Q01 --format markdown
node <skill-dir>/scripts/opc-relay.cjs render <taskDir> --id M-Q01
node <skill-dir>/scripts/opc-relay.cjs mark-relayed <taskDir> --id M-Q01 --render-hash <本次render返回的renderHash> [--message-id <宿主真实返回的消息ID>]
node <skill-dir>/scripts/opc-relay.cjs show <taskDir>
node <skill-dir>/scripts/opc-relay.cjs check <taskDir>
~~~

`render` 默认返回含 markdown 和 renderHash 的 JSON；`--format markdown` 只输出标题、空行和引用块。它逐行增加一次外层 `> `，保留正文原有 Markdown、段落、缩进、自身引用和代码，不提供内容净化或适宜性保证。`render/show/check` 均只读；`record` 与 `mark-relayed` 是明确写操作，只维护本任务的独立 `relay.json` 展示台账及自身 `.opc-relay.lock`，不修改 `task.json`、`quality.json`、`plan-review.json`、批准、返工预算或会话开关。读操作不创建目录、文件或锁，不刷新业务 updatedAt、内容和 mtime；这不是操作系统 access-time 保证。任务内路径拒绝越界、链接和身份/编号冲突，具体输入校验以配套脚本为准。

`render` 不自动标记已转播。主持人实际把渲染内容发到当前主聊天后，才以本次 renderHash 调用 `mark-relayed`；宿主未提供真实消息 ID 时不编造。登记、渲染或显式标记均不证明客户端已送达或用户已看见，`deliveryProof:false`。源原文或行区间变化时重新核实并追加新发言，不覆盖历史制造已送达记录；`show/check` 的待转播和新鲜度结果只反映本地记录。

无任务的开启确认、普通问答和只读状态可直接按第 0 节排版，或调用纯函数 `formatHost(spec)`。其 spec 仍提供 `id/kind/agentId/name`，并必须 `public:true`、`origin:host`、`hostAgentId=agentId`、`role:director`、`identitySource:reported`，以 `text` 代替 `source`，phase 可省。它只返回排版及 `deliveryProof:false`，不创建任务、台账、锁、源登记或计数记录。已有合适的本地输入文件时，也可调用：

~~~text
node <skill-dir>/scripts/opc-relay.cjs format --spec <已有本地host.json> --format markdown
~~~

`format` 仅打印排版，不写输入文件或任务。不要为了普通问答、状态查询或编号分配创建 spec 文件、任务或转播登记。所有辅助命令由负责人内部使用，老板无需记忆；脚本、看板或 HTML 成功不能代替实际发送、真实问答与当前方案批准。

## 7. 3.7.0 派工义务与持久事件队列

本节替代“转播记录完全可选”的新任务流程。新建、允许落盘且实际采用团队协作的任务，必须在第一次真实派工前显式启用新策略；单纯安装、新建任务或打开技能不等于已经启用。旧任务可在明确的当前切换点启用，不补造切换前的成员、事件或送达历史。

### 7.1 先登记义务，再派工

负责人使用 `opc-state.cjs configure-relay <taskDir> --mode audited|strict` 启用策略；它在 `task.json` 绑定 `relayPolicyRequired`，并用独立的 `relay-control.json` 保存义务和公开事件。删除台账不会解除已经绑定的要求。未配置的老任务保持原状态行为，不宣称历史完整。

每个真实派工先有 assignmentId、实际阶段 phase 和职责 role，收到工具真实返回后再绑定 agentId、稳定姓名及实际 dispatchId（宿主未提供时不得编造）。同一代理兼岗沿用同一身份，不把兼岗当两个独立评审人；进入新的实际阶段或接手新的派工时新增对应义务，换人保留旧记录。每条新公开回报按真实 sourceEventId 入队；修订另建事件并保留版本来源，不能原地改写已经声明发送的正文。

成员完成但没有公开正文时保留待补状态，实际向原成员请求。所有已登记义务必须真实绑定、完成并至少提供一条公开事件；每条已登记公开事件都要处理。失败、取消、未完成、未绑定、缺原文和待发送不能自动等同成功，主持人进度、摘要或“QA 已通过”也不能抵扣成员原话。没有实际参与的阶段不强迫凑人、凑话或编造共识。

### 7.2 audited：本地义务审计与主持人声明

以下命令由负责人在已有且允许写入的业务任务内调用；所有脚本自包含于本次实际加载的 `<skill-dir>/scripts/`，通过已解析的绝对路径调用，不写插件缓存或全局配置。JSON 只提供结构化事实，不执行其中的任意命令。示例默认直接用 Node；已有 shell 约定时使用相应包装器，例如要求 rtk 时加 rtk proxy，不把本机包装器当插件依赖。将占位路径和 ID 换成真实值，sourceEventId、代理 ID 和消息 ID 均须来自实际宿主事件。

~~~text
node <skill-dir>/scripts/opc-state.cjs configure-relay <taskDir> --mode audited
node <skill-dir>/scripts/opc-relay-control.cjs register <taskDir> --spec <派工义务.json>
# 实际派工返回后再绑定；不要预先伪造代理 ID。
node <skill-dir>/scripts/opc-relay-control.cjs bind <taskDir> --spec <真实派工绑定.json>
node <skill-dir>/scripts/opc-relay-control.cjs event <taskDir> --spec <真实公开事件.json>
node <skill-dir>/scripts/opc-relay-control.cjs finish <taskDir> --spec <真实完成结果.json>
node <skill-dir>/scripts/opc-relay-control.cjs render <taskDir> --id <返回的eventId> --format markdown
# 负责人实际向当前主聊天发送上一步输出后，才登记自己的发送声明。
node <skill-dir>/scripts/opc-relay-control.cjs declare <taskDir> --spec <发送声明.json>
node <skill-dir>/scripts/opc-relay-control.cjs inspect <taskDir>
node <skill-dir>/scripts/opc-relay-control.cjs check <taskDir> --phase <实际阶段>
~~~

本节的转播模式 `strict` 与质量协议中的复核档位 `strict` 是两个独立概念，不因选了业务严格档就获得宿主发送能力。

任务内 spec 字段：register 为 `{assignmentId,phase,role}`；bind 为 `{assignmentId,agentId,name,dispatchId?}`；event 为 `{assignmentId,sourceEventId,phase,public:true,text,source?,speechId?}`；finish 为 `{assignmentId,outcome,reason?}`，outcome 只记录真实的 completed、failed 或 cancelled，failed/cancelled 必须附非空 reason；declare 为 `{eventId,messageId?,threadId?}`。text 是成员单独提供的公开原始正文，原有标题和外层展示引用不重复包装；source 如提供，可记录 kind/sessionId/messageId/version 及任务内 file/startLine/endLine；选中文件正文必须与 text 完全一致，助手保存当时的文件摘要与正文快照。speechId 可显式承接第 0 节当前会话的稳定编号；省略时仅按本任务已有事件分配，不把任务内自动计数当跨任务会话去重。不要将私有支撑报告整份设为公开。实际字段与限制以当前脚本为准。

`audited` 通过只表示已登记范围内的义务与发送声明符合规则。未被登记的私下派工或漏接的宿主事件不会凭空被发现；本档没有主聊天发送回执验证能力，`declare` 不是送达证明，不能写成“已核实全员送达”。旧 `relay.json` 的 `mark-relayed` 不抵扣新队列，更不能升级为 `verified`。

### 7.3 strict：可信宿主适配器才可核实

严格模式必须由 `opc-relay-runtime.cjs` 的可信适配器实际控制派工、成员事件接收、当前主聊天发送及回读，并提供阶段事件水位/封口。安装包没有原生 Codex 适配器；普通命令行、手填 JSON 能力声明、静态消息 ID 和主持人确认都不能激活这些能力。无实时适配器时 fail closed，保留待办并说明能力缺失。运行时作为 JavaScript 库接入宿主；其命令行不提供可绕过适配器的派工、发送或核实通道，不存在手填 JSON 后就能启用的原生 Codex hook。

适配器回读到目标主线程内、实际助手作者及完整正文一致的消息后，才允许写 `verified`；发送返回本身不够。发送前后崩溃或结果未知时先按稳定幂等键查找，只有宿主能权威确认不存在时才可重试；不能确认就保留 unknown，禁止猜测成功或盲目重发。阶段封口必须先收取最终批次、处理全部事件并实时核验，再绑定当前台账摘要；晚到事件、正文变化或新增义务会使旧封口失效。核实消息记录仍不证明界面渲染或用户已经阅读。

### 7.4 状态推进、恢复与兼容

阶段汇总和最终答复前先读清单并处理待办。配置新策略的任务，在 phase 变化、submit-plan、record-delivery 及 completed 等本地推进入口核查转播要求；它与业务方案批准、质量 QA、返工预算分别检查，不以转播通过代替业务通过。停止、取消、blocked、review 等保留事实的退出仍可使用，不能为了继续工作清空台账、降级模式或伪造已完成。

上下文压缩、进程重启或交接后，先只读 inspect/check，再按原任务、成员、事件和幂等键恢复未处理队列；不重新初始化历史，也不从一条主持人摘要推断所有事件已发送。严格模式还须由可信适配器重新回读、核对水位及有效封口，旧磁盘标记不能代替实时核验。

无任务的开启确认、普通问答、只读状态及禁止落盘场景只按既有排版直接发言，不创建义务文件、业务任务或更新时间；明确说明未持久化、未获得机械完整性保证。查询旧任务也不自动启用新策略或迁移旧记录。
