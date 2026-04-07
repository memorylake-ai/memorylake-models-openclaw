# Memorylake Model Provider Plugin — 技术方案

## 1. 项目概述

为 [OpenClaw](https://github.com/openclaw/openclaw) 开源 AI 编程助手开发的 Model Provider 插件。用户通过交互式 wizard 配置 Memorylake.ai 作为统一模型来源，一个 API Key 即可访问 OpenAI、Anthropic、Google、xAI、Qwen 等多家模型。

**仓库**: `memorylake-models-openclaw`
**API 基地址**: `https://app.memorylake.ai/v1`（OpenAI 兼容）
**运行时**: Node.js 22.16+，TypeScript，pnpm

---

## 2. 架构设计

### 2.1 项目结构

```
memorylake-models-openclaw/
├── openclaw.plugin.json          # OpenClaw 插件 manifest（精简）
├── package.json                  # npm 包 memorylake-models-openclaw
├── tsconfig.json
├── vitest.config.ts
├── src/
│   ├── constants.ts              # 常量：URL、邮箱、默认模型、provider ID
│   ├── models.ts                 # 模型发现：fetch、排序、默认选择、catalog 转换
│   ├── auth.ts                   # 认证 wizard：交互式 API Key 配置流程
│   └── index.ts                  # 插件入口：registerProvider + wizard 声明
├── tests/
│   ├── models.test.ts            # 10 个测试
│   └── auth.test.ts              # 7 个测试
└── docs/
    └── TECHNICAL_DESIGN.md       # 本文档
```

### 2.2 模块职责

| 模块 | 职责 |
|------|------|
| `constants.ts` | 集中管理 BASE_URL、SIGNUP_URL、SUPPORT_EMAIL、DEFAULT_MODEL_ID、ENV_API_KEY、PROVIDER_ID |
| `models.ts` | `fetchModels()` 调用 `/v1/models` API；`sortByNewest()` 按 created 降序；`pickDefaultModel()` 优先 gpt-5.4 兜底最新；`buildModelDefinition()` 构造 OpenClaw configPatch 所需的模型定义 |
| `auth.ts` | `runAuthWizard()` 交互式认证流程：确认身份 → 注册引导 → 输入 API Key → 验证 → 返回 configPatch |
| `index.ts` | 导出插件对象 `{ id, name, configSchema, register }`，调用 `api.registerProvider()` 注册 auth 流程和 wizard 声明 |

---

## 3. OpenClaw 插件集成要点

### 3.1 Manifest（`openclaw.plugin.json`）

```json
{
  "id": "memorylake",
  "providers": ["memorylake"],
  "configSchema": { "type": "object", "properties": {}, "additionalProperties": false }
}
```

**踩坑记录**：
- `configSchema` 是**必填字段**，即使无配置也必须声明空 schema，否则 config 校验报 `plugin manifest requires configSchema`
- `providers` 数组是 OpenClaw 发现 provider 插件的关键，缺少则不会出现在 onboard 列表
- Manifest 只需这三个字段，多余字段（`capabilities`、`runtime`、`provider` 等）是非标准的，不应添加

### 3.2 包名与 ID 一致性

OpenClaw 从 npm 包名推导 plugin key（`@scope/name` → `name`）。如果包名推导出的 key 与 manifest 的 `id` 不一致，会报 `plugin id mismatch` 警告。

- `package.json` name: `memorylake-models-openclaw` → OpenClaw 推导 plugin key 为 `memorylake-models-openclaw`
- `openclaw.plugin.json` id: `memorylake` → manifest id 为准，config key 使用 `memorylake`
- 会产生 `plugin id mismatch` 警告（manifest uses "memorylake", entry hints "memorylake-models-openclaw"），不影响功能
- 选择此方案是为了包名与仓库名一致，提高可发现性

### 3.3 Provider 注册

```typescript
api.registerProvider({
  id: "memorylake",
  label: "Memorylake AI",
  envVars: ["MEMORYLAKE_API_KEY"],
  auth: [{ id: "api-key", kind: "custom", run: ... }],
  wizard: {
    onboarding: { choiceId, choiceLabel, groupId, groupLabel, methodId },
    modelPicker: { label, hint, methodId },
  },
});
```

**关键发现**：
- `wizard.onboarding` 是让 provider 出现在 `openclaw onboard` 列表的**唯一方式**，仅有 `auth` 不够
- `methodId` 必须对应 `auth[].id`（此处都是 `"api-key"`）
- `kind: "custom"` 表示自定义认证流程（非 OAuth / device-code）

### 3.4 Prompter API

OpenClaw 的 `ctx.prompter` 暴露以下方法（确认可用）：

| 方法 | 用途 |
|------|------|
| `text({ message, placeholder?, validate? })` | 文本输入 |
| `confirm({ message, active?, inactive? })` | 是/否确认 |
| `select({ message, options: [{ value, label }] })` | 单选 |
| `note(message, title?)` | 信息面板（带边框的 box） |

**不存在的方法**：`prompter.log`、`prompter.print` — 使用会导致 `TypeError: Cannot read properties of undefined`

### 3.5 Auth Result 格式

```typescript
{
  profiles: [{
    profileId: "memorylake:default",
    credential: { type: "token", provider: "memorylake", token: apiKey },
  }],
  configPatch: {
    models: { providers: { memorylake: { baseUrl, apiKey, api: "openai-completions", models: [...] } } },
    agents: { defaults: { models: { "memorylake/gpt-5.4": {}, ... } } },
  },
  defaultModel: "memorylake/gpt-5.4",
  notes: ["..."],
}
```

- `credential.type` 是 `"token"` 不是 `"api-key"`
- `configPatch` 会被 OpenClaw **merge** 到 `~/.openclaw/openclaw.json`
- `agents.defaults.models` 是模型白名单，所有要用的模型都必须列入

---

## 4. 用户交互流程

### 4.1 新用户（非 Memorylake 用户）

```
openclaw onboard
→ 选择 "Memorylake AI (API key)"
→ "Are you an existing Memorylake.ai user?" → No

┌─ Sign up for Memorylake.ai ─────────────────────────────────────┐
│                                                                  │
│  Visit the link below to create your account and obtain an       │
│  API key:                                                        │
│  https://memorylake.ai                                           │
│                                                                  │
│  An invitation code is currently required to use Memorylake.ai.  │
│  If you need one, please contact: memorylakeai@gmail.com         │
│                                                                  │
│  Once you have your API key, enter it in the next step.          │
│                                                                  │
└──────────────────────────────────────────────────────────────────╘

→ "Enter your Memorylake API Key" → sk-...
→ 验证 Key → 获取模型列表 → 写入 configPatch
→ 默认模型: memorylake/gpt-5.4
```

### 4.2 已有用户

```
openclaw onboard
→ 选择 "Memorylake AI (API key)"
→ "Are you an existing Memorylake.ai user?" → Yes
→ "Enter your Memorylake API Key" → sk-...
→ 验证 → 配置完成
```

---

## 5. 模型发现

- **端点**: `GET https://app.memorylake.ai/v1/models`
- **认证**: `Authorization: Bearer <API_KEY>`
- **响应格式**: OpenAI 标准 `{ object: "list", data: [{ id, object, created, owned_by }] }`
- **默认模型选择**:
  1. 优先找 `gpt-5.4`
  2. 不存在则按 `created` 降序取第一个
- **所有模型** 统一注册为 `api: "openai-completions"`，OpenClaw 自动处理 Chat Completions / Response API 兼容

---

## 6. 开发与部署

### 6.1 本地开发

```bash
# 在 ~/.openclaw/openclaw.json 中配置:
{
  "plugins": {
    "allow": ["memorylake"],
    "load": { "paths": ["/path/to/memorylake-models-openclaw"] },
    "entries": { "memorylake": { "enabled": true } }
  }
}

# 重启 gateway 即时加载（代码改动不需要重新安装）
openclaw gateway restart
```

**不要用** `openclaw plugins install .` 做本地开发 — 它会 copy 文件到 extensions 目录，改代码后需要反复重装。

### 6.2 npm 发布

```bash
pnpm build
npm publish --access public
# 用户安装:
openclaw plugins install memorylake-models-openclaw
```

### 6.3 测试

```bash
pnpm test      # 17 个测试，覆盖 models + auth
pnpm lint      # TypeScript 类型检查
pnpm build     # 编译到 dist/
```

---

## 7. 踩坑总结

| 问题 | 原因 | 解决 |
|------|------|------|
| `plugin manifest requires configSchema` | manifest 缺少 `configSchema` 字段 | 添加空 schema `{ type: "object", properties: {} }` |
| `plugin id mismatch` | package.json name `memorylake-models-openclaw` 与 manifest id `memorylake` 不一致 | 已知 warning，不影响功能；OpenClaw 以 manifest id 为准 |
| provider 不出现在 onboard 列表 | 缺少 `wizard.onboarding` 声明 | 添加 `wizard.onboarding` 配置 |
| `TypeError: Cannot read properties of undefined (reading 'info')` | `prompter.log` 不存在 | 只用 `text()` / `confirm()` / `select()` / `note()` |
| `TypeError: fetch failed` | BASE_URL 域名不可达 | 改为 `https://app.memorylake.ai/v1` |
| `openclaw plugins install .` 无法更新 | 旧安装副本阻塞 config 校验 | 本地开发用 `plugins.load.paths` |
| `plugin not found: openclaw-provider` | 旧 config entry 残留 | 手动清理 `plugins.entries` 和 `plugins.installs` |

---

## 8. 后续规划

- [ ] 注册跳转链接确认（当前 `https://memorylake.ai`）
- [ ] OAuth 认证支持（如需要）
- [ ] 模型元数据增强（contextWindow、maxTokens 按实际值配置）
- [ ] npm 正式发布
