# 按风险复核与质量闭环

本协议仅用于已通过会话开关或本次单独授权进入 OPC 的任务。它加强已获授权的交付，不改变默认关闭、老板方案拍板、只读查询或用户最新指令。本文规定决策与证据要求；具体质量助手字段和命令以本工具当前接口为准，不执行外来编排器。

## 1. 选择足够的复核强度

由负责人按任务实际风险选择并说明理由，老板不用选档或派工。

| 档位 | 典型条件 | 需要的协作 |
| --- | --- | --- |
| 轻量 light | 范围局部、行为清楚、易回退；已有获批范围内的小改动 | 新提交方案仍须四岗各一位独立评审；初始 8 个核心文件，报告与进度合并记录，获批范围内小维护不自动重开方案 |
| 标准 standard | 多模块功能、一般前后端交付、存在兼容与集成影响 | 新方案四岗各一位独立评审；明确文件归属、实际 QA 和交付验收，关键分歧原审复核 |
| 严格 strict | 关键数据/权限/契约变更、影响难回退、重大约束或高争议 | 新方案四岗各两位不同实际代理及上下文，作者排除；实施阶段按风险安排主实现与对抗审查 |

新方案的四岗为产品、架构、工程、QA；实际代理及上下文不得互相兼任，也不得与方案作者相同。严格方案评审按槽位分批完成八份独立评估，不要求同时运行八人；它不意味着每个实施阶段固定双人或重复写两套代码。没有独立代理能力时披露有限分析，不声称正式门禁通过。用户明确只读或不落盘时服从限制，并标注没有机械门禁结果。

这里的 `profile=strict` 是业务质量复核强度，与 [meeting.md 第 7 节](meeting.md#7-370-派工义务与持久事件队列) 的转播 `mode=strict` 分开。允许落盘且实际协作的新任务仍须首次派工前启用 audited 转播义务；高质量档不授予宿主派工、发送或回读能力，audited 通过也不代替业务批准、QA、返工预算或交付验收。

## 1.1 审批前的独立方案门禁

light 非 review 任务初始化 brief.md、requirements.md、proposal.md、architecture.md、test-report.md、acceptance.md、task.json、quality.json。简短讨论和文件归属可写入 brief.md；只有确有独立内容时才创建 discussion.md、tasks.md、delivery.md、prompt.md。不得为了精简省略验收项、源码/验证关联、实际测试或交付入口；独立评审报告仍须按门禁生成并保留来源。standard/strict 和 review 的原始文件布局保持兼容。

新 build/plan 的提交与批准须通过当前候选独立评审；review 按审查授权处理。候选指纹、问题等级、原审复核、审批前预算及旧 RETURN 承接只在 [plan-review.md](plan-review.md) 维护，批准与旧任务兼容见 [workflow.md](workflow.md)“审批协议”。本文件只维护实施阶段的质量链路，不把文件指纹视为身份认证。

## 2. 双视角首轮与交叉复核

1. 负责人准备同一目标、约束、事实代码基线、获批范围和验收依据，明确每位成员可编辑的文件、输出文件及禁止触碰区域。
2. A/B 首轮采用不同关注面和独立初始上下文，只看共同输入，不预先看另一人的结论。工具允许时以精简上下文创建独立代理；若实际继承了对方结论，披露独立性不足，不称盲评。
3. 第一轮分别写各自的评估文件，再将真正有影响的分歧或反例交叉复核。第二轮保留原稿，不在同一路径无标记覆盖首轮；每份结果说明阶段、轮次、实际执行者、输入与结论依据。
4. 每次修订重新检查 PASS/FAIL/不可判定及具体否决原因，不仅比较 claims 字符串。相同 ID 不代表语义相同，不同措辞也不自动判冲突。不采用多数表决代替事实判断。
5. 负责人形成可追溯的推荐/集成结论，可以写专业摘要和合成稿，但须保留原观点和取舍依据，不能润色掉反对意见或代造独立结论。

建议视角：

| 职责 | A | B |
| --- | --- | --- |
| 产品 | 价值、主流程、最小范围、可验收性 | 边界、权限、异常与反例，需求是否值得做 |
| 架构 | 可实现性、接口/数据、兼容和实施顺序 | 约束冲突、失败模式、并发、恢复与回滚 |
| 工程 | 沿用现有结构实施并自测 | 对抗审查、失败输入、回归用例和集成风险，不默认另造一套实现 |
| QA | 按 AC 的功能覆盖和证据 | 测试假阳性、测试自身缺陷、异常/中断和未覆盖场景 |
| 交付 | 需求到证据的追溯、实际入口 | 交付档位、运行依赖、回退和遗留风险 |

不展示原始内部推理或编造角色对话；给老板的是事实、观点、共识、异议与决策摘要。

## 3. 明确集成每个独有发现

主负责人维护单一事实源：当前获批 proposal.md、requirements.md 的 AC 和 architecture.md 的实现约定。评估原稿可保留，但下游以已处理分歧的主稿与显式补充决定为准。

对 B 或任何复核者的独有发现逐项记录：

- 条目 ID 与来源评估文件。
- 采纳、不采纳或待决；各自依据。
- 责任人与实际落点：需求/设计段落、业务文件或回归测试。
- 已采纳项的集成与复验结果。

只把“补充建议”放进 JSON 或附录，不复制实际修改、不补测试，不算集成。若修改共享文件，由负责人指定唯一写入者或安排顺序；不能让多个代理同时覆盖同一文件。实际 Git worktree/checkout 或明确目录基线才叫隔离工作区；mkdir 空目录、不同名字或提示词约束不构成文件不可见隔离。

## 4. 稳定追溯链

从老板能检查的行为结果开始，建立：

AC-001 → ARCH-001 → 实际改动文件 → CHECK-001 证据 → 最终验收结论

- AC：需求验收项，写明触发条件、操作和预期结果。可以用自动化测试、接口/浏览器操作或相称的观察证据判定，不强迫所有业务条件变成一个单测断言。
- ARCH：承接哪些 AC 的设计决定、接口/数据或兼容约束，标明负责人和必要取舍。
- 改动文件：项目相对路径、承接的 AC/ARCH；声明的文件与实际变更一致。删除/重命名也须有理由和验证，不将缺文件自动当完成。
- CHECK：实际验证的命令/操作、工作目录、时间、结果及证据路径。分别记录静态阅读、单元测试、构建、接口、浏览器和真实环境，不互相替代。
- 验收：每个必要 AC 的通过、失败或未验证；已解决缺陷和残留风险；实际使用入口与交付档位。

ID 在同一任务内稳定且唯一；重排文字不重编号。新增业务范围、删除必要 AC 或改变重要约束需走方案变更及当前版本批准。已获批范围内补充反例、测试或技术细化，由团队处理并保留同一 AC 的关联。

质量账本由负责人单写，独立成员只写分配的评估与证据文件。质量助手可验证结构、关联、路径、证据文件与内容摘要新鲜度；它不能证明记录者真实身份，不能仅凭现有文件证明命令实际运行，也不能替代业务判断。助手自己执行并记录的命令结果，只说明该次命令的真实观察，不保证所有 AC 已被该命令覆盖。

## 5. 按责任退回并修复

每次退回提供三件套：依据条目 ID、具体条款/复现或证据、建议修订方向；明确发现阶段、责任阶段和受影响范围。猜测需标明未确认，不能为了“打回”制造缺陷。

| 判定码 | 责任方 | 应修正的内容 |
| --- | --- | --- |
| REQUIREMENT_GAP | 产品 | 遗漏或冲突的业务范围与验收项 |
| INFEASIBLE | 产品 | 与硬约束冲突的需求范围；架构提供可行替代依据 |
| AC_UNTESTABLE | 产品 | 无法客观判定的验收标准 |
| CONTRACT_CONFLICT | 架构 | 不自洽或无法满足获批范围的接口/数据/实施约定 |
| SOURCE_DEFECT | 开发 | 源码实现与已定契约/AC 不一致 |
| TEST_DEFECT | QA | 测试、夹具、断言或测试环境定义本身错误 |
| TRACE_GAP | QA | 检查缺失的关联/证据，协调实际负责方补齐；不补造通过结果 |
| DELIVERY_GAP | 交付 | 入口、档位、运行说明、交付清单或回退口径缺口 |

修测试不能用来掩盖真实源码缺陷，修源码也不默认承认所有失败都归开发。根因尚未确定时先定位再分配。退回后恢复受影响责任方并重做相称复核；上游变化影响下游时明确作废并重验其旧证据，不复用陈旧 PASS。

## 6. 有界返工与升级

实施质量退回的上限是每责任阶段两轮（含初始轮），全局三次。审批前方案评审另行最多三次纠正修订，第四次升级并停止自动重试，不混用两个账本或重置预算。负责人在登记实施退回前合并同一责任方同一轮的发现并去重；每次 record-return 都计为一次退回，重复执行不是幂等重试。用户提出不同预算时核对工具支持与影响，不手改 JSON，耗尽后更不能自行抬高上限。

预算用于自动返工，不代替老板的业务方案批准。普通范围内修复不逐个找老板确认；到达上限、关键分歧证据不足或需要改变已批范围时：

1. 写升级卡，列明当前获批范围、失败条目、已尝试内容、证据、影响及剩余风险。
2. 提供一个推荐处理办法；只有真正影响业务的范围/风险/环境选择才交老板。
3. 停止受影响链路自动推进，保留 review；未受影响的只读整理可以继续，不标 completed、不伪造共识。
4. 用户决定后记录其原话和新约束；范围改变则重新提交当前方案批准，再恢复对应责任阶段。

不得通过新建任务 ID、清空计数、换阶段名、重复跑同一目录或把失败改成警告来绕过预算。环境缺失如实报告，不因不便验证就默认为通过。

## 7. QA 与交付经理分别验收

QA 依据实际实现逐项验证 AC，复验已修缺陷并提供结果。交付经理随后独立核对追溯链、集成状态、关键缺陷闭环、使用入口和交付口径；具备代理能力时由未实现该变更的真实子代理按 [交付职责](roles/delivery.md) 承担。无法独立复核则明确披露，不假称通过了独立终验。

交付经理可以抽查、复核实际启动或代表性操作，不能仅因收到 QA_REPORT 就签收。库/CLI 工具给实际核验的调用方式；网页/服务入口必须真实启动并确认可用后才称“可体验”。不必为证明验收重新机械地重复全套无变化测试，新增集成风险或失败才扩大验证。

交付档位清楚区分：

| 档位 | 可声称的结果 |
| --- | --- |
| 开发版 | 源码及相称本地验证，可有明确运行前置条件 |
| 体验版 | 当前环境中存在已核验的可用体验入口与访问条件 |
| 待发布 | 发布材料与前置检查已整理，但发布动作未完成 |
| 已发布 | 已有授权的实际发布动作和目标环境验证证据 |

构建、上传、测试和发布是不同事实，不能互相替代。状态和文件存在不是完成证明。最终给老板简明功能结果、使用入口、验收清单、风险与未验证范围；必要条件未满足保留 review/blocked，不拿模拟或占位证据填写真实交付成功。

## 8. 内部质量助手

脚本 scripts/opc-quality.cjs 仅供负责人维护质量记录，不要求老板操作命令或选择角色。<skill-dir> 为当前插件实际加载的主技能目录，定位规则见 [plugin-runtime.md](plugin-runtime.md)。示例默认直接用 Node；仅当用户已有 shell 约定时使用相应包装器，不把本机工具当插件依赖。会话关闭或只读状态查询不得借助手新建/更新质量记录。

quality.json 的 schemaVersion 为 1，主要字段是 profile（light/standard/strict）、status（open/passed/blocked-review）、maxAttemptsPerStage、maxRework、reworkCount、requirements、checks 和 returns。实施阶段上限 2、全局退回 3；不能直接改 JSON 解除门禁。新建 build/plan 自动建账，build 的 task.json 中 qualityRequired=true；旧任务不自动补出看似已通过的账本。plan-review.json 按需由方案评审助手创建，字段和命令见 plan-review.md。

当前命令入口：

~~~text
node <skill-dir>/scripts/opc-state.cjs init <project> --title <标题> --goal <目标> --mode build --quality-profile standard
node <skill-dir>/scripts/opc-quality.cjs init <旧任务目录> --profile standard
node <skill-dir>/scripts/opc-quality.cjs show <taskDir>
node <skill-dir>/scripts/opc-quality.cjs check <taskDir> --stage plan
node <skill-dir>/scripts/opc-quality.cjs check <taskDir> --stage architecture
node <skill-dir>/scripts/opc-quality.cjs check <taskDir> --stage qa
node <skill-dir>/scripts/opc-quality.cjs check <taskDir> --stage delivery
node <skill-dir>/scripts/opc-quality.cjs set-requirement <taskDir> --id AC-001 --summary <验收项摘要> --architecture ARCH-001 --owner product --files <项目相对文件,项目相对文件> --checks CHECK-001,CHECK-002
node <skill-dir>/scripts/opc-quality.cjs revise-requirement <taskDir> --id AC-001 --reason <关联修订依据> --architecture ARCH-001 --files <当前项目相对文件> --checks CHECK-003
node <skill-dir>/scripts/opc-quality.cjs inspect-check <taskDir> --id CHECK-001 --stage qa --spec <任务目录内命令JSON>
node <skill-dir>/scripts/opc-quality.cjs record-check <taskDir> --id CHECK-001 --stage qa --spec <任务目录内命令JSON>
node <skill-dir>/scripts/opc-quality.cjs record-observation <taskDir> --id CHECK-002 --stage qa --evidence <任务目录内证据文件> --summary <实际观察摘要>
node <skill-dir>/scripts/opc-quality.cjs record-return <taskDir> --code SOURCE_DEFECT --ref AC-001 --evidence <具体证据> --fix <修订方向>
node <skill-dir>/scripts/opc-quality.cjs resolve-return <taskDir> --id RETURN-001 --check CHECK-003 --summary <修复与复验结论>
node <skill-dir>/scripts/opc-quality.cjs resolve-return <taskDir> --id RETURN-001 --plan-issue ISSUE-001 --summary <旧审批前退回的独立承接与原审复核结论>
node <skill-dir>/scripts/opc-quality.cjs record-delivery <taskDir> --tier 体验版 --entry <实际验证的入口> --reviewer <实际验收者> --evidence acceptance.md
~~~

阶段参数使用 plan、architecture、qa、delivery，不把模式或阶段名称当实施授权。命令参数中带空格的路径和摘要按当前 shell 正确引用，示例的占位内容必须换成实际值，不能原样执行。

requirements 条目关联 id、summary、architectureId、owner、files 与 checkIds。先在 requirements.md 中稳定分配 AC，再在技术文件中保留 ARCH 和检查关联，关联逐步明确后登记账本；新增 ID 不重复登记，后续用 revise-requirement 补充或修订 architecture/files/checks 关联并给出 reason，保留 revisions 历史。该命令不替用户改变 AC 的业务语义，不把 --reason 当批准；业务范围变化仍重新提交当前方案拍板。

record-check 的 spec 是任务目录内 JSON，结构为：

~~~json
{"command":["实际可执行文件","参数1"],"cwd":".","inputs":["src/example.js","tests/example.test.js"],"timeoutMs":60000}
~~~

inspect-check 只读校验现有 spec，返回程序/参数、cwd、超时、覆盖输入、批准状态和 blockers/canExecute；不启动命令、不创建文件或锁。预览是快照，不是执行预留、实施授权或沙箱。命令输出和参数入账前经过集中脱敏，明显凭证 argv 会被拒绝。仅新记录脱敏，不改写历史证据；对已知格式尽力处理，不保证识别任意、自定义或编码秘密，公开证据前仍核对实际内容。outputHashes 计算实际观察到的 UTF-8 命令流摘要；输出上限或中止时不代表未观察输出完整。

record-check 由助手以参数数组实际执行并记录退出码、结果及证据，不把模型自己填写的“通过”当执行结果，不使用隐式 shell。inputs 列出实际依赖的项目相对源码/测试文件；助手同时覆盖 AC 映射的文件并对输入、spec 与日志做指纹。Windows 的 .cmd/.bat 不是原生可执行文件，确有需要时使用已明确授权的包装器。build 在任何阶段（包括 --stage plan）调用 record-check/record-observation 都须当前方案有效批准，没有审批前执行豁免；方案研究使用真实只读证据与独立评审报告，不借质量记录命令执行产品改造或迁移。外部操作仍受既有授权约束。超时、非零退出或缺环境保留真实失败，不改为默认通过。

record-observation 记录人工/工具实际观察及任务内证据文件、摘要与内容指纹；它能校验文件存在及内容是否仍匹配，不能证明观察者身份或证据描述必然真实。观察未实际执行时不得用占位文本登记为通过。源码、需求、测试或环境变化可能使旧证据失效，需要核对影响并复验。

record-return 用于当前方案已批准后的实施退回，必须引用已有 AC、具体证据与修订方向，按责任映射计入实施预算；审批前新发现会拒绝并指向 opc-plan-review.cjs，不以改阶段或执行检查绕过批准。到达预算后保留 review、写升级卡，不能换 ID 或重写状态解除。

旧记录中已存在的审批前 RETURN，只有新独立评审发现以 sourceReturnId 精确承接其原引用、责任方、证据和请求修复内容，且由原评审人完成当前候选复核、完整方案门禁通过后，才可用 resolve-return --plan-issue 关闭。没有匹配承接或完整通过就继续保留；该兼容路径不授权审批前执行 record-check/record-observation，也不允许直接手改旧退回。

修复后使用新的 CHECK ID 实际复验，旧 CHECK 不覆盖或删除。用 revise-requirement 将该 AC 的当前检查关联修订为适用的新证据，历史失败保留审计；助手按当前引用的检查判定，不能让已被修复的历史失败永久阻挡交付，也不能绕开仍然必要的失败项。随后 resolve-return 关联同一 AC 当前映射且内容新鲜、实际成功的检查，写明修复与复验结论；没有实际复验不能只凭摘要关闭缺陷。新退回通过 checkIdsAtReturn 保存登记前已有的检查 ID，关闭与最终 QA/交付门禁均拒绝复用这些旧检查。缺少此快照的旧记录不自动迁移，要求复验检查的 observedAt 严格晚于退回 at；缺失、相等或无法判定时保留未通过并重新复验。交付门禁拒绝尚未解决的退回项。

预算已经耗尽的 blocked-review 需要用户明确决定和本版实际支持的恢复方式，不能由负责人直接改账本继续循环。当前不提供自动增加预算或解除 blocked-review 的命令；经用户明确调整范围后，可建立关联旧档案的新任务承接，保留旧问题和决定依据，不得偷偷新建任务绕过预算。文件锁恢复不会改变质量预算或 blocked-review。助手检查只是必要结构与事实约束；“check 通过”不等于完整业务验收、独立双岗认证或外部发布成功。

record-check 的进程退出码 0 只表示成功记录了一次实际命令结果；记录中的 check.exitCode 仍可能非零。真正判断通过必须运行 check --stage qa 或 delivery；其 passed=false 时进程退出 1。不要把记录成功写成测试通过。

新 build/plan 自动建立质量账本，复核档在 state init 的 --quality-profile light|standard|strict 中确定，默认 standard。quality init --profile 用于尚无账本的旧任务；现有账本不能用重复 init 改档。各档都须有必要 AC 和实际证据；light 的新方案仍是四岗各一位独立评审，只精简篇幅与相称步骤，不免除门禁。

## 9. 并发检查与文件锁诊断

一次只读 check 调用内按 CHECK ID 去重校验，并复用该调用的方案/批准和文件摘要；返回后丢弃缓存。不得跨调用复用新鲜度，也不得省去实际执行提交前对批准、spec、源码和账本的独立复核。检查过程中发现文件变化仍须失败，性能数字仅以实际基准为准。

record-check 采用短台账锁预留检查 ID 和输入/批准快照，释放台账锁后执行命令，再取短锁复核并合并结果。不同 ID 的检查可并行，同 ID 不能重复执行；执行中的源码、命令 spec、当前批准、需求或退回变化会阻止旧结果成为有效通过证据。执行标记和每 ID 锁用于区分仍在运行的命令和中断，不把父进程退出当作命令必然结束。

全部主助手使用 opc-lock.cjs 记录锁所有者。运行以下命令只读诊断，不删除锁或更改任务：

~~~text
node <skill-dir>/scripts/opc-lock.cjs doctor <taskDir> --lock .opc-quality.lock
~~~

仅在实际需要恢复且已核实所有者的情况下，运行 recover-lock，并提供 doctor 返回的 --pid、--process-start、--token 及 --reason。工具要求原所有者及相关检查进程已退出或可确定 PID 已复用，精确核对文件所有者并保存恢复审计；不按锁年龄自动删除。OS 启动时间查询失败时正常写入可继续，但活进程身份不明时不能恢复。旧式空锁、无效锁、外地主机锁及恢复互斥守卫自身不能由命令强制删除，需停止相关操作后离线人工核实。恢复文件锁不授予实施权限、不补造检查结果、不重置质量返工预算。

record-delivery 须先通过当前 QA 检查；已配置转播策略的任务还须单独满足其转播门禁，不用旧 relay.json、mark-relayed 或主持人“QA 已通过”的摘要抵扣成员事件。记录开发版/体验版/待发布/已发布、实际入口、实际验收者以及任务目录内 acceptance.md 的内容指纹。“已发布”还须 --release-evidence 指向当前任务内真实发布证据；脚本只验证记录和文件新鲜度，不认证 reviewer 身份或发布真实性。旧源码、测试、命令 spec、输出证据或验收文档改动后，旧通过记录不能直接复用。
