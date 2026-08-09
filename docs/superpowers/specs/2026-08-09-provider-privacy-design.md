# VibCut Provider 与隐私设计

日期：2026-08-09

## 1. 目标

本阶段把现有 Provider 占位入口改为真实可用的 Agent Runtime，并满足以下产品门禁：

- 本机 Codex CLI 可以在已安装、已登录时参与口播语义分析。
- Claude Code 可以在已安装、已登录时参与分析；未安装时明确显示不可用。
- 第三方 API 第一版采用 OpenAI-compatible Responses API。
- 国内 API 内置阿里云百炼 / 通义千问预设，同时支持自定义 Responses API 地址。
- API Key 仅以加密形式保存在 VibCut 应用数据目录，不写入项目、SQLite、日志或 renderer。
- 用户可以按项目关闭云 AI；关闭后只运行本地固定规则，不发起模型请求。
- v1 云分析只发送字幕、时间戳、剪辑目标和选中 Skill 文本，不上传视频或音频。

不在本阶段实现 DeepSeek、Kimi 的 Chat Completions 适配器，也不实现产品自有云账号。

## 2. 模型职责边界

大模型负责语义判断，不直接修改媒体：

1. 理解自然语言剪辑目标。
2. 判断口误、废话、语义重复、过长铺垫和应保留的情绪停顿。
3. 输出带时间范围、理由和风险等级的结构化剪辑候选。
4. 结合 Skill 规则调整判断方式。

本地确定性层继续负责：

- 转写和时间戳来源。
- 固定规则检测。
- 模型输出校验、去重和风险兜底。
- 建议接受 / 拒绝、时间线生成、字幕同步和 FFmpeg 导出。
- 原素材保护和用户确认。

模型不得直接删除源文件、写时间线或执行 FFmpeg。

## 3. 接入方案

### 3.1 Codex Runtime

- 用系统 `PATH` 查找 `codex`。
- 用 `codex login status` 检查登录状态，不读取 Codex 凭证。
- 分析时使用 `codex exec` 的非交互模式。
- 在独立临时目录运行，启用 `--ephemeral`、`--sandbox read-only`、`--ignore-rules` 和 `--skip-git-repo-check`。
- 通过 stdin 传入完整分析请求，通过 `--output-schema` 约束最终 JSON。
- 只读取最后结果，不把 CLI 事件、Token 或原始模型输出写入项目日志。

### 3.2 Claude Code Runtime

- 用系统 `PATH` 查找 `claude`；缺失时状态为“未安装”。
- 用 Claude Code 自身认证状态，不复制其凭证。
- 分析使用 `claude -p --output-format json --permission-mode plan --max-turns 1`。
- 在独立临时目录运行，不授予项目文件目录。
- 本机未安装 Claude Code 不阻塞 Codex 或第三方 API。

### 3.3 第三方 Responses API

支持两个配置预设：

- `qwen-bailian`：阿里云百炼 / 通义千问。用户填写所在地域的 Responses base URL、模型 ID 和 API Key。
- `custom-responses`：任意 OpenAI-compatible Responses API。用户填写 HTTPS base URL、模型 ID 和 API Key。

VibCut 将 base URL 规范化到 `/responses`，请求使用：

- `Authorization: Bearer <API Key>`
- `Content-Type: application/json`
- `model`
- `input`
- 可选 `reasoning.effort`

阿里云百炼文档明确支持 OpenAI-compatible Responses API。不同地域和业务空间使用不同域名，因此 UI 不硬编码用户的 Workspace ID。

### 3.4 不采用的方案

- 不把所有模型流量先发给 VibCut 自有服务器：v1 没有账号、计费和隐私基础设施。
- 不在本阶段同时支持 Responses 与 Chat Completions：会扩大解析、测试和厂商差异处理范围。
- 不直接读取 Codex / Claude Code 的本地 Token：由各自 CLI 管理认证更安全，也避免违反账号接入边界。

## 4. 配置与安全存储

### 4.1 非敏感配置

SQLite 的 `provider_configs` 增加：

- `provider_preset`：`codex-cli`、`claude-code-cli`、`qwen-bailian`、`custom-responses`。
- `base_url`：第三方 Responses base URL；CLI Provider 为空。
- `last_error`：脱敏后的最近连接错误。
- `credential_configured`：仅表示是否存在凭证，不包含凭证值。

模型 ID、推理强度、默认 Provider 和连接状态继续保存在 SQLite。

### 4.2 敏感配置

- API Key 使用 Electron 42.4.1 的异步 `safeStorage.encryptStringAsync` 加密。
- 加密 Buffer 写入 `<appData>/credentials/provider-<id>.bin`。
- 解密只发生在 Electron 主进程请求即将发送时。
- renderer、preload 返回值、数据库、项目目录和错误日志不得出现 Key。
- 删除或替换配置时同步覆盖或删除旧凭证文件。
- `safeStorage` 不可用时拒绝保存 Key，不退化为明文。

## 5. 隐私开关与数据流

每个项目保留 `cloudAiEnabled`：

- 新项目默认关闭。
- 用户开启时，设置面板固定显示“将发送字幕文本、时间戳、剪辑目标和 Skill 规则；不会发送视频或音频”。
- 关闭后，Agent Runtime 忽略已连接云 Provider，只运行本地固定规则。
- Codex CLI、Claude Code 和第三方 API 都视为云能力，统一受该开关控制。
- 既有项目保留其已存设置，避免静默改变用户选择。

请求数据流：

1. Electron 主进程读取项目隐私设置。
2. 本地规则先生成候选。
3. 云关闭时直接返回本地候选。
4. 云开启且 Provider 已连接时，组装字幕、目标、Skill 和本地候选摘要。
5. Provider 返回 JSON。
6. 本地解析器验证并合并结果。
7. renderer 只收到最终建议，不收到凭证或原始请求头。

## 6. 模型输出契约

模型必须返回一个 JSON 对象：

```json
{
  "detections": [
    {
      "startMs": 12600,
      "endMs": 14800,
      "action": "remove_redundancy",
      "reason": "重复解释上一句话",
      "riskLevel": "medium"
    }
  ]
}
```

本地校验规则：

- 时间必须位于字幕总时长内，且 `endMs > startMs`。
- action 必须属于现有剪辑动作枚举。
- riskLevel 只能是 low、medium、high。
- 中高风险默认不选中；包含事实、数字、专有名词时风险不得低于 high。
- 无效项单条丢弃；整个响应无法解析时任务失败并保留旧建议。
- 与本地候选高度重叠时合并，风险等级取更高值。

Responses API 厂商对结构化输出参数的支持可能不同，因此 v1 使用明确 JSON 提示和本地严格校验，不依赖厂商专有 `response_format`。

## 7. 设置界面

设置面板沿用现有浅色工具型布局，不新增页面路由。

### Provider 区

- Codex：显示安装、登录、连接状态；提供“重新检测”和“设为默认”。
- Claude Code：显示安装、登录、连接状态；未安装时提供明确说明，不显示可用假象。
- 通义千问：base URL、模型 ID、推理强度、API Key、连接测试、设为默认和清除凭证。
- 自定义 Responses：同上，但不提供固定厂商文案。
- API Key 输入只显示占位状态“已安全保存”，永不回填明文。

### 项目隐私区

- 使用开关控制当前项目的云 AI。
- 没有当前项目时只显示默认说明，不伪造可保存状态。
- 云开启但没有已连接 Provider 时，显示可恢复错误并引导配置。

所有按钮必须具备加载、成功、错误和不可用状态。

## 8. 错误处理

- CLI 未安装：状态为 unavailable，不启动分析子进程。
- CLI 未登录：状态为 not_configured，提示到对应 CLI 完成登录。
- API Key 无效：连接测试返回 error，错误信息脱敏。
- Endpoint 非 HTTPS：拒绝保存；仅允许 `http://localhost` 和 `http://127.0.0.1` 用于本地开发模型。
- URL 中包含用户名或密码：拒绝保存。
- 请求超时：60 秒后取消，保留旧建议。
- 用户取消 Agent：中止 fetch 或 CLI 子进程。
- 云关闭：不得探测或调用模型，只保留本地分析。
- Provider 响应包含 Key 或 Authorization 字样时，不写入 UI 日志。

## 9. 测试与验收

### 单元测试

- safeStorage 可用、不可用、保存、读取、替换和删除。
- 数据库迁移与旧 Provider 记录兼容。
- URL、模型 ID、推理强度和凭证输入校验。
- Codex / Claude CLI 安装与登录状态解析。
- Responses 请求头、请求体、超时、取消、非 2xx 和无效 JSON。
- 模型输出边界、动作、风险、事实数字升级和重叠合并。
- 云关闭时任何云 adapter 都不被调用。

### Renderer 测试

- 四种 Provider 入口与真实状态。
- 通义千问和自定义 Responses 表单。
- API Key 永不回填。
- 项目云开关、数据发送说明、加载和错误状态。

### Electron E2E

- 使用本机 Codex 登录状态完成连接检测，但不依赖真实付费分析作为自动测试门禁。
- 使用本地 mock Responses HTTP 服务完成：保存加密 Key、连接、设为默认、重启沿用、生成语义建议。
- 关闭云开关后 mock 服务请求计数保持为零，本地规则仍生成建议。
- 检查项目目录、SQLite、renderer 文本和测试日志均不包含测试 Key。

### 发布门禁

- 全量 unit、typecheck、credential audit、Electron E2E、生产构建和 packaged app 验证全部通过。
- fresh code-reviewer Stage 1 / Stage 2 均通过后，Provider 与隐私修复阶段才可标记 Done。

## 10. 官方依据

- OpenAI Codex CLI：本机 `codex-cli 0.140.0` 提供 `login status`、非交互 `exec`、`--ephemeral`、`--sandbox` 和 `--output-schema`。
- Anthropic Claude Code CLI：<https://docs.anthropic.com/en/docs/claude-code/cli-usage>
- Electron safeStorage：<https://www.electronjs.org/docs/latest/api/safe-storage>
- 阿里云百炼 Responses API：<https://www.alibabacloud.com/help/zh/model-studio/qwen-api-via-openai-responses>
- DeepSeek 当前 OpenAI 兼容入口：<https://api-docs.deepseek.com/zh-cn/>
- Kimi 当前 OpenAI Chat Completions 兼容入口：<https://platform.kimi.ai/docs/api/overview>
