# 公开发布准备状态

截至 2026-12-07，当前版本为 **1.2.1**。用户已明确选择 MIT 许可，版权署名及公开发布者均为 Friday。本轮范围为源码与本地产物的开源准备；增加文件、通过校验或生成 ZIP 均不表示已在 GitHub 发布、进入官方目录或完成真实桌面验收。

本页分别记录许可与来源、维护安排、发行验证及官方目录提交。各项按适用范围处理；私密联系渠道、远端 CI 和桌面实测等未完成项应如实披露，不统一作为 GitHub 源码采用 MIT 许可的法律门槛。

## 准备状态

| 事项 | 当前状态 | 后续核验／适用要求 |
| --- | --- | --- |
| 公开发布者与展示名称 | 已完成用户确认：Friday；不从 GitHub 账号名推定其他身份、公司或邮箱 | 同步插件元数据与当前文档，公开联系按实际已建立渠道描述 |
| 项目开源许可与版权署名 | 已完成用户确认：自有内容 MIT，版权署名 Friday | 保留完整 [LICENSE](../LICENSE)，同步元数据与分发产物；固定 Schema 等第三方材料不改为 MIT |
| 基础工具 3.6.0／3.6.1／3.7.0 来源范围 | 原始导入历史及已审查基线保留于 [provenance.json](../plugins/opc-team/provenance.json)；来源摘要用于追溯，不单独证明第三方权利 | 保留实际来源与改动范围；新增第三方内容时按其适用许可处理 |
| 固定 Agent Plugins Schema | 本地已核对：1.0.0 Schema 适用 Apache-2.0，完整许可已保留，内容摘要未改变；仅用于开发校验，不进入插件 ZIP | 保留固定来源、摘要及完整许可，见 [第三方许可与来源](../THIRD_PARTY_NOTICES.md) |
| 开发依赖及发行素材 | 本地已核对：锁定开发依赖分别适用 MIT／BSD-3-Clause，不 vendoring、不进入插件 ZIP；发行范围不含第三方头像或历史测试夹具 | 保留依赖自身许可与原版权声明；分发范围改变时同步必要通知，见 [第三方说明](../THIRD_PARTY_NOTICES.md) |
| 第三方通知 | 已补充本地 [第三方许可与来源](../THIRD_PARTY_NOTICES.md) 与 Schema 完整 Apache-2.0 许可；固定 Schema 上游未附适用的 NOTICE | 后续如新增须随 ZIP 分发的第三方材料，同步复制、白名单、摘要与测试并检查最终 ZIP |
| 私密漏洞渠道与支持版本 | 未建立并验证可公开入口，未承诺维护范围 | 指定责任并验证私密接收与通知，更新 SECURITY.md；不能用公开 Issue 收漏洞 |
| 行为准则执行与申诉联系 | 交流标准已写明；正式负责人、私密接收与独立复核安排未确认 | 确认真实可执行安排后更新 CODE_OF_CONDUCT.md |
| GitHub 远端状态 | 可见性、默认分支、Issues 可用性、CI 实跑、保护规则、tag 和 Release 未核验 | 由维护者在实际远端核验并保存证据 |
| 本地检查及产物 | 最终结果以本轮验证记录为准，不在此预填成功 | 见 [VALIDATION.md](VALIDATION.md)，核对最终提交、版本及实际 ZIP 摘要 |
| 公共提交准备检查 | 严格入口 `npm run validate:submission` 默认 public；`npm run validate:codex` 使用 codex 配置；另有手动 CI `public_readiness` job。发布者已确认为 Friday，实际检查结果另记 | 核对每个真实入口的运行发现，不把配置或普通矩阵当结果；与基础 `npm run validate` 及 GitHub 源码分发分开，不伪造信息 |
| 桌面安装与真实多代理业务流程 | 本轮尚无真实桌面验收结论 | 在目标客户端通过 UI 安装、新会话调用并执行代表性流程，保留真实证据 |
| 官方公共目录 | 尚未提交或发布，门户身份核验与审核未验证；不因有 marketplace 获得收录资格 | 按实际门户核验身份与适用提交要求，由维护者 review 后另行提交 |

## 完成顺序

1. 按已确认的 MIT、Friday 版权署名及发布者信息同步正文、元数据与当前文档；保留 `private: true` 防止 npm 误发布，GitHub 开源无需取消该保护。
2. 按实际源码及 ZIP 内容核对第三方来源、许可与必要通知；无法确认的内容继续如实记录，不用摘要代替许可凭证。
3. 对最终差异执行本地校验、测试、构建和打包，保留真实失败、跳过、日志和 SHA-256；不覆盖历史版本产物。
4. 分别核验远端 CI、社区入口和实际桌面安装，不用配置或 CLI 注册结果代替 UI 验收；私密渠道仅在真实建立后更新对应政策。
5. 维护者按具体分发目标复核提交、许可、通知、版本、产物与未验证范围，再准备新 tag／Release 或适用的目录提交。本轮不自动执行发布。

## 依据与边界

- 当前项目自有内容采用 [MIT 许可证](../LICENSE)，版权署名为 Friday；固定 Schema 保留 Apache-2.0，其他材料范围见 [第三方许可与来源](../THIRD_PARTY_NOTICES.md)。GitHub 公开可读与项目许可的区别见 [GitHub 许可说明](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository)。
- [社区文件](../CONTRIBUTING.md) 便于协作，不证明权利、联系、测试或发布完成。
- 来源、导入版本和摘要有助于审计，不能替代权利人的许可凭证。
- 本地 marketplace 用于开发、测试或适当授权的团队分发，不等于进入官方公共目录；安装入口以 [OpenAI 插件打包文档](https://developers.openai.com/plugins/build/plugins) 为准。
