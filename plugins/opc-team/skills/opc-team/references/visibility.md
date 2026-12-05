# OPC 协作可见性协议

本协议用于已开启的会话或已获单次团队授权的任务。它规定怎样让老板看到真实观点、方案分析和执行结果，不增加业务范围、团队授权或外部权限。修改/安装本工具本身不表示当前聊天已开启团队。

## 1. 当前展示选择

当前会话开启期间的所有助手回复、主聊天真实转播和独立展示台账，统一按 [meeting.md](meeting.md) 执行，本文件不重复维护排版或 relay 契约。各实际子代理提交公开原文，主持人及时逐条呈现，自己的摘要另作主持人播报；关键问答实际发送并取得回应，不编造其他岗位内容。此模式不是客户端原生多作者群聊。无任务问答仅排版，不为看板或留痕建档。

## 2. 来源与可见性

保留真实代理标识、独立报告、问题送达、回应及提问者反馈的关联。随机中文姓名与岗位按 identity.md 沿用；成员介绍、转播、名册和可选片段只用文字，不展示头像、人物图片链接、占位徽章或表情头像，不调用图像生成工具。历史头像相关字符串仅为 legacy 兼容留存，插件不携带或下载头像素材，不参与展示；原生应用或工具卡片由客户端控制，不声称改变它们或过去的消息。collaboration.json、团队看板.md、方案对比.md 用于辅助复盘，不证明活动已发生。状态和历史查询仍只读，不创建或刷新记录。

relay-control.json 在允许落盘且实际协作的新任务首次派工前显式配置，维护每次派工/实际阶段的义务及真实公开事件队列；阶段汇总、最终答复和恢复时按 [meeting.md 第 7 节](meeting.md#7-370-派工义务与持久事件队列) 核对。relay.json 只保留 legacy 来源摘要、排版与主持人声明，不抵扣新队列，不代替 collaboration.json 的事件或方案比较，也不改批准、质量与预算。源正文不包含主持人标题或外层引用包装；详细规则见 [meeting.md](meeting.md#2-主聊天逐条转播)。任何看板、静态片段、登记、渲染或主持人声明均不证明客户端已送达或用户已看见；strict 的适配器核实边界只在 meeting.md 维护。

## 3. 事实、来源与独立性

每次派工保留实际工具返回的 actor/agent 标识、职责和明确文件归属；工具未提供独立上下文或真实代理时如实标记。源报告保留实际收到的公开发言、问题、回应、提问者确认及相关 AC/ARCH/CHECK ID；可另外提供结论、依据和建议处置。只记录真实收到的内容，不能由负责人代写一份文件就称它来自独立 QA。没有真实多人能力时明确说明降级，不把负责人换口吻说话称为圆桌会议。

报告、质疑、回应、决策、测试和验收事件应引用任务内非空源文件；记录时固定其摘要，后续源文件变化则显示证据过期。分歧通过事件关联串起，不删除旧意见以制造一致。修订应追加新事件和新源文件，不能覆写旧事件 ID 或旧方案对比版本。来源标识和摘要校验帮助追溯，不认证人的身份、不证明独立审查或业务正确性。

质疑只针对会影响选择、风险或验收的具体问题。回应说明采纳/不采纳、事实依据和实际落点，提问者的后续确认说明问题是否解决及方案影响；尚无回应、未确认解决或证据不足的内容保留未决/待验证。发言与问答关联可记录在源报告及现有事件的 summary、evidence、relatedTo 中，具体格式见 [meeting.md](meeting.md)，不新增或改写辅助工具的事件类型、字段或算法。没有替代方案时说明为何无需比较，不为填表虚构第二方案、精确工期、费用或投票结果。

## 4. 方案对比与老板拍板

先在 proposal.md 完成当前推荐方案，使用状态助手提交当前版本，再登记对应版本和内容摘要的方案对比。比较范围、收益、实施代价/依赖、风险与可行性；缺乏依据的成本保留定性影响或待验证。只给一个推荐，说明选与不选的依据，并列待老板决定的业务取舍。

对比记录绑定提交时的方案版本与内容摘要。方案变化、重提版本或证据变化后，旧对比保留历史并标过期；不得让旧对比看起来仍对应最新提案。应更新主方案、重新提交并追加当前对比。对比、推荐或看板显示都不产生批准，负责人仍按原审批协议等老板明确同意当前版本。

新项目尚未确定目录时，先在聊天论证。确需且用户允许落盘时，按 [workflow.md](workflow.md)“新项目尚未选目录”在已授权的现有工作区内建立文档型临时任务；拿到真实 taskDir 后才记录来源、看板和方案对比，不在插件缓存写提案、不为助手建虚假业务工程。获批并确定正式目录后保留原始报告、版本和历史，按迁入规则建立正式任务。没有落盘权限时只在聊天保留实际公开内容并披露无文件看板，不为展示延迟真实交流。

## 5. 内部辅助命令

opc-visibility.cjs 只维护本地展示档案，不启动子代理、服务、模型或外部客户端。命令由负责人内部调用，老板无需记忆或执行；<skill-dir> 指本次实际加载的主技能目录，见 [plugin-runtime.md](plugin-runtime.md)：

~~~text
node <skill-dir>/scripts/opc-visibility.cjs init <taskDir>
node <skill-dir>/scripts/opc-visibility.cjs record <taskDir> --spec <task-local.json>
node <skill-dir>/scripts/opc-visibility.cjs set-options <taskDir> --spec <task-local.json>
node <skill-dir>/scripts/opc-visibility.cjs render <taskDir>
node <skill-dir>/scripts/opc-visibility.cjs show <taskDir> --view board
node <skill-dir>/scripts/opc-visibility.cjs show <taskDir> --view options
node <skill-dir>/scripts/opc-visibility.cjs show <taskDir> --view events
~~~

spec 必须是任务目录内的实际 JSON；字段和校验以配套脚本及测试为准，不能执行 spec 中的任意命令。init/record/set-options/render 是明确写操作，只在协作实际生效且需要维护展示记录时使用。show 是只读，不创建缺少的档案、不渲染落盘、不更新时间，不改 task.json、quality.json 或 approval。状态/看板查询只用只读路径；已有源记录变化需要写回时先在真实工作流程处理，不能借查询改写历史。

以上写入规则属于 `opc-visibility.cjs`，不要与 legacy `opc-relay.cjs render` 或新 `opc-relay-control.cjs render` 混淆：后两者只读返回 Markdown/JSON，不生成看板文件，也不自动声明已转播。legacy 六类操作、无任务 `formatHost` 和新义务队列见 [meeting.md 第 6、7 节](meeting.md#6-legacy-转播留痕与排版兼容)。

### 事件输入契约

以下仅为字段示例，真实任务必须替换为实际代理 ID、收到的摘要与源报告，不能把示例登记成已发生的活动。先保存为任务内 JSON，再交给 record：

~~~json
{
  "id": "EVT-001",
  "type": "report",
  "role": "architect",
  "actor": {"kind": "subagent", "id": "实际工具返回的代理标识", "independence": "shared-context"},
  "summary": "可公开的结论、关键依据和对方案的影响",
  "stance": "concern",
  "status": "completed",
  "evidence": ["reports/architecture-v1.md"]
}
~~~

type 支持 assignment/report/question/response/decision/progress/test/acceptance；role 支持 director/product/architect/engineer/qa/delivery。actor.kind 支持 main/subagent/user；主代理或用户的 independence 为 not-applicable，实际子代理按工具上下文填写 independent 或 shared-context，不确定时保守采用 shared-context 并说明限制。stance 可省略或为 support/concern/oppose/neutral；status 可省略或为 queued/running/completed/blocked。response 必须用 relatedTo 指向已经存在的事件 ID，质疑和决策也可关联已有事件。除 assignment/progress 外必须有非空 evidence 源文件。

所有 id 为 1–80 位字母、数字、下划线或连字符，首位字母或数字；路径均相对任务目录，禁止越界和符号链接。相同 ID、相同内容重试不写入；修订用新 ID 和新源文件。输入不接受原始思考字段或任意命令字段。

### 方案对比输入契约

set-options 自动绑定当前已提交且摘要匹配的方案，不由输入填写审批或方案 hash：

~~~json
{
  "id": "OPTIONS-001",
  "actor": {"kind": "main", "id": "实际负责人标识", "independence": "not-applicable"},
  "alternatives": [{
    "id": "A",
    "title": "实际候选方案",
    "benefits": "范围与收益",
    "effort": "有依据的投入、依赖或待验证项",
    "risks": "主要风险",
    "feasibility": "可行性结论及限制",
    "evidence": ["reports/architecture-v1.md"]
  }],
  "recommended": "A",
  "rationale": "采用该方案及排除有意义替代项的理由",
  "unresolved": ["需要老板决定的实际业务取舍"]
}
~~~

alternatives 接受 1–6 个真实选项；不强制凑第二个。新增对比采用新 ID，旧版本永久保留；当前方案重提、文件变更或证据过期时，旧对比不再作为当前实施依据。账本最大 2 MiB，超过时拒绝本次追加并保留旧文件；负责人明确处理归档与后续记录，不自动删历史或重置任务。展示输出发生写盘故障时，以原始账本与源材料恢复，不能由缓存推导批准。

每次新事件或方案对比登记后生成派生文档；任务阶段或审批已发生真实变化时，由负责人在该工作步骤随后 render 更新快照。显示错误或脚本不可用时继续在聊天明确报告实际状态，并保留源材料；展示失败不能绕过批准或质量门禁。不要手改账本伪造事件或通过。

## 6. 在 Codex 中查看

当前主聊天恢复为主持人转播的默认展示位置，原生子代理活动入口及各自线程用于核对来源。看板和方案对比只作辅助复盘；用户请求查看时使用实际存在的文件/线程入口，不编造链接，不将文件展示说成原生消息作者合并。未要求时不另开用户聊天、客户端或浏览器，过期证据须标明。

文件看板不增加固定原生侧栏，不保证客户端自动刷新；若编辑器仍显示旧内容，按查看需要重新打开/读取当前文件。老板无需反复提问才能旁听实际发生的公开发言与交接。

“查看团队讨论”“查看历史会议”“打开团队看板”“查看已有方案对比”只读取已存在的记录和源证据；只读打开文件不改变记录。不据此开启团队、重开会议、创建任务、安排新研究、修改方案或批准实施。未找到记录时如实说明，不补造历史。
