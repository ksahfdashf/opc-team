# 构建与发布

## 版本与验证

1. 同步根 VERSION、package.json、标准插件清单和 Codex 兼容清单中的版本。
2. 执行 `npm run validate` 和 `npm test`，保留真实失败与跳过。
3. 执行 `npm run build`、`npm run pack:plugin`，核对 ZIP 顶层插件目录、文件白名单和 SHA-256。
4. 在 Windows、macOS 的目标 Codex 客户端分别验证安装、首次设置、显式调用、新会话默认关闭、升级、卸载和任务记录保留。远端 CI 尚未运行时不得填已通过。

## GitHub 团队分发

本仓库的市场入口为 `.agents/plugins/marketplace.json`，插件源是同仓库相对路径 `./plugins/opc-team`。保留既有 Git 历史，由维护者检查差异后自行提交、推送并创建版本标签；这些外部动作不会由构建工具自动执行。

同事通过 `codex plugin marketplace add ksahfdashf/opc-team` 添加市场，再在 `/plugins` 安装并开启新会话。当前实现没有把插件写入任何人的全局技能或代理目录。

普通团队仓库分发与官方公共插件目录提交是不同流程。进入公共目录前，明确许可证、发布者信息和使用说明，并按官方门户审核要求处理。当前 LICENSE 仅声明尚未选择开源许可，不是 MIT 等开源授权。

## 产物边界

产物不包含开发测试、生成夹具、历史报告、个人安装副本、全局安装器、第三方头像或凭证。运行数据保存在实际业务项目 `.opc/tasks/`；插件缓存按只读资源使用。旧版人工安装与插件管理器互相独立，不在插件安装或卸载时偷偷迁移、覆盖或删除旧全局文件。
