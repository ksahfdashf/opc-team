# 第三方许可与来源

本项目自有内容由 Friday 按根目录 [MIT 许可证](LICENSE) 授权。下列第三方材料保留其各自许可，不因根目录许可证而改为 MIT。

## 固定的 Agent Plugins Schema

- 文件：[plugin.schema.json](schemas/agent-plugins/1.0.0/plugin.schema.json)。
- 上游：[Agent Plugins specification](https://github.com/agentplugins/agent-plugins-spec)，固定版本 1.0.0。
- 授权：[上游许可划分](https://github.com/agentplugins/agent-plugins-spec/blob/68f7a78ff1fe9f6702832a286ceb378667224169/LICENSE.md) 将 Schemas、源码和脚本按 Apache-2.0 授权；其文档采用的 CC-BY-4.0 不用于本 Schema。
- 完整许可：[Apache License 2.0](schemas/agent-plugins/1.0.0/LICENSE)。
- 本地副本保留了数组展开等排版，JSON 语义与上游相同；来源及固定摘要见 [source.json](schemas/agent-plugins/1.0.0/source.json)。未给该第三方原件添加 Friday 版权声明。

此 Schema 仅用于开发校验，不进入插件 ZIP。其上游固定版本未附适用于该 Schema 的 NOTICE 或额外署名条目。

## 开发校验依赖

开发依赖由 [锁文件](schemas/validator/package-lock.json) 固定，通过 npm 获取，不在仓库中 vendoring，也不进入插件 ZIP：

| 依赖 | 版本 | 许可 |
| --- | --- | --- |
| Ajv | 8.17.1 | MIT |
| fast-deep-equal | 3.1.3 | MIT |
| fast-uri | 3.1.9 | BSD-3-Clause |
| json-schema-traverse | 1.0.0 | MIT |
| require-from-string | 2.0.2 | MIT |

依赖包各自携带完整许可与原版权声明；如果以后改变分发范围，将这些包或其他第三方内容打入发行产物，应同时保留相应许可及必要通知。

## 插件发行边界

插件 ZIP 包含完整根 MIT 许可证，不包含固定 Schema、开发 node_modules、第三方头像或历史测试夹具。代码导入历史继续记录于 [provenance.json](plugins/opc-team/provenance.json)，来源摘要不替代第三方授权。
