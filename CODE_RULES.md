# CODE_RULES.md

> 代码协作约定。只描述当前有效规范；架构与产品范围见 `PLAN.md`。

## 目录职责

```text
src/app/           页面、路由、页面级数据加载
src/components/    UI 与可复用交互组件
src/features/      业务逻辑
src/lib/           数据库、AI、PDF 等基础能力
src/types/         核心业务类型
src/config/        默认配置
```

依赖方向：

```text
Page
→ Component
→ Feature / Service
→ lib
→ Database / AI / PDF
```

禁止：
- 页面直接承载复杂 AI 调用、PDF 解析、数据库细节
- UI Component 直接执行裸数据库查询
- `lib/` 反向依赖 `features/`、`components/`、`app/`
- feature 直接修改其他 feature 的内部状态

## 模块协议

- 页面组合放 `src/app/**/page.tsx`
- 业务组件按领域放 `src/components/<domain>/`
- 业务行为按领域放 `src/features/<domain>/`
- 数据库访问统一经 service
- AI 调用统一走 `src/lib/ai/`
- PDF 底层能力统一走 `src/lib/pdf/`
- 默认 Paper Types / AI Fields 统一放 `src/config/`
- 动态 AI Field 统一通过 `FieldDefinition` + `Paper.ai_values[fieldDefinitionId]` 访问
- 不在组件中新增临时业务 schema
- 跨 feature 调用只使用公开 service/function

## 命名规范

React Component：

```text
PascalCase.tsx
```

示例：

```text
PaperHeader.tsx
AIFieldItem.tsx
KnowledgeCardItem.tsx
```

普通 TypeScript：

```text
kebab-case.ts
```

示例：

```text
parse-paper.ts
run-ai-field.ts
paper-service.ts
```

核心类型：

```text
Paper
Project
Highlight
KnowledgeCard
FieldDefinition
```

避免：

```text
Data
Item
Info
Manager
Helper
Utils2
Temp
New
Final
```

变量和函数命名优先表达业务语义，不使用无意义缩写。

## TypeScript

- 核心业务对象必须有明确类型
- 禁止在核心业务路径大量使用 `any`
- 外部 API / PDF parser / AI response 进入业务层前做显式转换或校验
- nullable / optional 字段必须在类型中显式声明
- 不通过类型断言掩盖真实类型问题
- 公共 service 的输入输出必须有明确类型

## 组件规范

- 组件保持单一职责
- 展示组件不直接处理底层 IO
- 异步业务逻辑优先放 feature/service
- 页面主要负责数据装配、路由参数、布局组合
- 组件 props 不透传大而无定义的 object
- 同一交互逻辑出现 2 次以上时评估抽组件/函数；不为了抽象而抽象
- 文件同时承担数据获取、状态管理、业务逻辑、复杂 UI 时必须拆分
- 避免形成持续增长的巨型页面或巨型组件

## 配置规范

默认配置统一放：

```text
src/config/default-ai-fields.ts
src/config/default-paper-types.ts
```

禁止在多个组件中重复硬编码：

```text
设计实践
用户洞察
工具方法论
文献综述
```

默认 Prompt 只保留单一来源。

## AI 调用规范

统一链路：

```text
FieldDefinition.prompt
→ features/ai-fields/run-ai-field.ts
→ lib/ai/client.ts
```

要求：
- UI 不直接调用模型 API
- Secret 不进入浏览器
- Prompt 与模型 client 分离
- 单字段生成与整篇分析复用同一执行入口
- AI 返回失败时只影响当前字段/任务，不使 Paper 页面整体失败
- AI output 保存前按 FieldDefinition.type 归一化
- 用户编辑后的值按普通业务数据保存，不额外暴露 AI/人工状态标签
- 新增 FieldDefinition 不自动批量重跑旧 Paper

## PDF 规范

```text
components/reader/   Viewer/UI
lib/pdf/             parser / selection / positioning
features/highlights/ highlight persistence / business logic
```

要求：
- PDF.js 或其他 viewer 底层调用不散落到多个页面
- Highlight 至少保存 `text + page`
- viewer 可提供稳定位置时保存 `position`
- position 失效时必须回退到 page jump
- Knowledge Card 回跳原文统一复用 Reader 定位能力

## 数据库规范

- 页面和 UI 不直接写 SQL
- CRUD 统一经 service
- schema 变更必须同步 `PLAN.md`
- 动态 AI Fields 不增加 Paper 固定列
- 多对多关系显式建关系表或由当前 ORM 的标准 relation 表达
- 删除 Paper 前明确处理 Highlight / KnowledgeCard 的关联策略
- 数据写入应保证失败时不产生明显半成品记录

## 错误处理

外部能力允许降级：

```text
Metadata parsing failed → 手动填写
AI extraction failed → 当前 Field 显示 Retry
Keyword not found → 留空
PDF exact positioning failed → 回退 page jump
Website/PDF unavailable → 保留 Paper 其他数据
```

要求：
- 单个模块失败不导致整页崩溃
- 用户可恢复的错误提供明确重试入口
- 不吞异常；server 日志保留必要上下文
- 对用户展示可执行的信息，不直接暴露内部 stack trace

## 异步状态

所有异步操作至少区分：

```text
idle
loading
success
error
```

要求：
- 生成、导入、解析、保存过程有明确反馈
- 提交中禁用重复操作
- 长任务不使用无反馈的按钮状态
- error 后允许 Retry
- optimistic update 仅用于失败可可靠回滚的场景

## Runtime Data

不提交 Git：

```text
uploaded PDFs
local database
AI cache
PDF parsing cache
temporary files
generated runtime data
API keys
.env*
```

可提交：

```text
code
schema
config
seed/default definitions
tests
documentation
```

## Secrets

- API Key / DB credential 仅从环境变量读取
- `.env*` 不提交 Git
- Secret 不出现在前端 bundle
- Secret 不写入测试 fixture
- 日志不得打印完整 token / key / credential

示例：

```text
OPENAI_API_KEY
DATABASE_URL
```

## 样式规范

- 页面级样式按当前技术栈统一组织，不在业务逻辑中拼大量 inline style
- 动态状态优先 class / data attribute / CSS variable
- 重复视觉原语收敛到 `components/ui/`
- 不在不同业务组件重复实现同一 Button / Dialog / Input 基础行为
- 视觉调整不引入业务依赖

## 测试

最低检查：

```text
lint
typecheck
build
```

核心 E2E：

```text
Add Paper
→ Paper Detail
→ Edit AI Field

Open PDF
→ Highlight

Highlight
→ Make Card

Knowledge Card
→ Open source PDF

Paper
→ Associate Project
```

推荐 Playwright。

测试数据：

```text
test/fixtures/
```

要求：
- 测试不依赖真实用户数据
- AI / metadata / PDF 外部请求优先 mock
- 修复核心流程 bug 时补对应回归测试
- CI 至少执行 lint + typecheck + build；E2E 视当前运行环境接入

## Git / 变更约定

- 一次改动聚焦一个明确目标
- 不顺手重构无关模块
- 不提交 runtime data / secrets
- 数据模型、目录结构、核心链路变更同步更新 `PLAN.md`
- 删除旧代码前确认无调用；不保留无用途的 `_old` / `_new` / `backup` 文件
- 依赖升级单独处理，避免与大功能混在同一改动中
- 未经需求定义不引入新的状态管理、ORM、UI framework、AI abstraction 等基础设施

## 协作约定

- 页面改 `src/app/`
- UI 改 `src/components/`
- 业务逻辑改 `src/features/`
- AI / PDF / DB 基础能力改 `src/lib/`
- 默认值改 `src/config/`
- 类型改 `src/types/`
- 新功能先确认属于现有 domain，再决定文件位置
- 优先复用现有 component/service；没有明确复用价值时不提前抽象
- 未在 `PLAN.md` 定义的模块不自行扩展

## 完成标准

代码改动完成前至少确认：

```text
类型正确
无明显重复逻辑
无无用代码/import
无硬编码 Secret
无意外 schema 变化
lint 通过
typecheck 通过
build 通过
```

涉及核心用户流程时同时验证对应交互或 E2E。

## 文档维护规范

- 本文件只保留当前有效代码规范
- 规范变更直接更新当前条目，不在正文记录历史过程
- 架构、目录、数据模型、产品链路归 `PLAN.md`
- 历史排坑或迁移记录如需保留，放 `docs/archive/<topic>-YYYY-MM.md`
