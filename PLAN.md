# PLAN.md

> 项目现状速查（只描述当前有效架构 + 待做；未在本文档中定义的功能不自行扩展）。
> 代码规范见 `CODE_RULES.md`。

## 项目简介

个人使用的轻量 AI 论文管理与阅读工具。
1. 论文导入与结构化：链接/PDF → Metadata → 自定义 AI Fields
2. 论文阅读与标注：PDF Reader → Highlight / Note
3. 知识沉淀：Highlight → Knowledge Card → 回跳原文
4. 研究组织：Paper / Knowledge Card → Project

核心链路：

```text
Add Paper
→ Parse Metadata
→ Run AI Fields
→ Library
→ Paper Detail
→ PDF Reader
→ Highlight / Note / Make Card
→ Knowledge Card
→ Project
```

## 架构

```text
UI
├─ Library
├─ Paper Detail
├─ PDF Reader
├─ Knowledge Cards
├─ Projects
└─ Settings
   ├─ Paper Fields
   └─ AI Fields

Domain
├─ Paper
├─ Project
├─ Highlight
├─ KnowledgeCard
└─ FieldDefinition

Service
├─ paper-service
├─ ai-field-service
├─ highlight-service
├─ knowledge-card-service
└─ project-service

Infrastructure
├─ database
├─ ai client
└─ pdf parser/viewer
```

依赖方向：

```text
Page
→ Component
→ Feature / Service
→ lib
→ Database / AI / PDF
```

## 核心数据模型

```ts
type Paper = {
  id: string
  title: string
  chinese_title?: string
  website_url?: string
  pdf_source?: string
  publication_source?: string
  paper_types: string[]
  published_at?: string
  keywords: string[]
  reading_status: 'To Read' | 'Reading' | 'Read' | 'Archived'
  project_ids: string[]
  my_notes?: string
  ai_values: Record<string, string | string[]>
  created_at: string
  updated_at: string
}

type Project = {
  id: string
  name: string
  description?: string
  created_at: string
  updated_at: string
}

type Highlight = {
  id: string
  paper_id: string
  text: string
  page: number
  position?: unknown
  note?: string
  created_at: string
}

type KnowledgeCard = {
  id: string
  title: string
  content: string
  paper_id?: string
  highlight_id?: string
  source_text?: string
  source_page?: number
  project_ids: string[]
  tags: string[]
  created_at: string
  updated_at: string
}

type FieldDefinition = {
  id: string
  name: string
  prompt: string
  type: 'short_text' | 'long_text' | 'list'
  enabled: boolean
  order: number
  created_at: string
  updated_at: string
}
```

关系：
- Paper ↔ Project：多对多
- KnowledgeCard ↔ Project：多对多
- Highlight → Paper：多对一
- KnowledgeCard → Highlight：可选来源
- Paper.ai_values 使用 `field_definition_id` 作为 key，不将 AI Fields 固化为数据库列

## Paper 基础字段

```text
原文标题
中文简要标题
官网链接
PDF
来源
类型
发布时间
关键词
阅读状态
Project
My Notes
```

说明：
- `原文标题`：论文正式标题
- `中文简要标题`：AI 生成，可编辑；用于快速理解论文主题，不要求逐字翻译
- `官网链接`：论文正式页面、DOI 页面、arXiv 页面或出版方页面
- `PDF`：上传文件或远程 PDF
- `来源`：会议、期刊或出版平台，如 CHI 2026 / DIS 2025 / Design Studies / arXiv
- `类型`：支持多选；AI 可自动判断，用户可修改
- `发布时间`：论文正式发布时间
- `关键词`：优先读取原论文 Keywords / Author Keywords / Index Terms；不存在则留空，不用 AI 补造
- `阅读状态`：To Read / Reading / Read / Archived
- `Project`：可关联一个或多个项目
- `My Notes`：整篇论文自由笔记

## Paper 类型

默认值：

```text
设计实践
用户洞察
工具方法论
文献综述
```

支持多选。默认值集中配置，不散落在组件中。

## Paper Fields 设置

入口：

```text
Settings
→ Paper Fields
```

支持：
- show / hide
- rename display label
- reorder

只修改展示层，不删除底层字段数据。

## AI Fields

AI 分析字段由 `FieldDefinition` 动态定义，不写死在 Paper Schema 中。

默认字段：

```text
一句话总结
核心问题
核心贡献
使用方法
实验与验证
对我的作用
```

`中文简要标题` 单独存于 `Paper.chinese_title`，不作为 FieldDefinition。

### 默认 Prompt

#### 一句话总结

```text
用一句简洁中文总结这篇论文最值得记住的内容。
不要复述标题，不要写背景性废话。
```

#### 核心问题

```text
说明这篇论文真正试图解决的问题，包括：问题是什么、为什么值得解决、现有方式的主要不足。避免机械复述 Abstract。
```

#### 核心贡献

```text
总结这篇论文相较已有工作真正新增的内容。优先说明提出了什么新设计、方法、系统或框架，与现有工作相比改变了什么，以及最重要的贡献是什么。避免重复完整论文内容。
```

#### 使用方法

```text
解释作者具体如何完成这项工作。根据论文内容优先按“输入 → 方法/流程 → 输出”或“问题 → 方法 → 实施过程”表达，重点描述实际采用的方法、工具、设计流程或系统机制。
```

#### 实验与验证

```text
总结作者如何验证设计、方法、工具或系统。根据论文实际内容提取用户实验、可用性测试、设计验证、Prototype Evaluation、Controlled Experiment、Deployment、Comparative Study、Case Study、Quantitative Evaluation、Qualitative Evaluation 等实际采用的验证方式及关键结论。
```

#### 对我的作用

```text
总结这篇论文对用户当前工作的具体价值：为什么值得读、可以借鉴什么、哪些设计/方法/工具/实验方式/框架可以复用、对当前 Project 有什么具体帮助。如果 Paper 已关联 Project，结合 Project.description 分析。
```

## AI Fields 设置

入口：

```text
Settings
→ AI Fields
```

支持：

```text
Add Field
Delete Field
Enable / Disable
Rename
Edit Prompt
Change Type
Reorder
```

AI 输出保存：

```ts
Paper.ai_values[field_definition_id]
```

FieldDefinition 变化不修改 Paper Schema。

单字段操作：

```text
Edit
Regenerate
```

页面级操作：

```text
Re-analyze
```

行为：
- Edit：修改当前值并保存
- Regenerate：仅重新运行当前 FieldDefinition
- Re-analyze：按当前启用的 FieldDefinitions 重新生成
- 新增 FieldDefinition 后，旧 Paper 对应字段显示“尚未生成”，由用户主动 Generate
- 不因 FieldDefinition 改动自动批量重跑旧 Paper

## Metadata 解析

添加 Paper：

```text
Paste URL
Upload PDF
```

导入后尝试识别：

```text
title
website_url
pdf_source
publication_source
published_at
keywords
paper_types
```

解析失败时允许留空和手动编辑。

关键词只读取论文原始关键词字段；无原始关键词则留空。

## Library

默认 Table View。

默认列：

```text
原文标题
中文简要标题
来源
类型
发布时间
关键词
阅读状态
Project
```

交互：

```text
Search
Sort
Filter by reading_status
Filter by paper_types
Filter by project
```

点击行进入 Paper Detail。

## Paper Detail

```text
[Title]
[Chinese Title]

Publication Source
Paper Types
Published Date
Keywords
Reading Status
Projects

[Open Website]
[Open PDF]

----------------
AI Notes
[Dynamic AI Field...]
----------------
My Notes
```

AI Notes 按 `FieldDefinition.order` 动态渲染。

## PDF Reader

入口：

```text
Paper Detail
→ Open PDF
```

功能：

```text
PDF display
Page navigation
Text selection
Highlight
Add Note
Make Card
```

文字选择菜单：

```text
Highlight
Add Note
Make Card
```

Highlight 至少保存：

```text
text
page
position（可获取时）
note
```

点击 Highlight：
- 打开对应 Paper PDF
- 跳转对应 page
- 有 position 时定位到高亮位置

## Knowledge Cards

### 创建

```text
Select text
→ Make Card
```

初始来源数据：

```text
paper_id
highlight_id（存在时）
source_text
source_page
```

AI 可基于选中文本生成：

```text
title
content
```

保存前允许编辑。

### List

列表卡片只显示：

```text
title
content preview
```

### Detail

```text
Title
Content

Source Paper
Source Text
Source Page
[Open in PDF]

Projects
Tags
```

`Open in PDF`：
- 打开对应 Paper
- 跳转 source_page
- 有 position 时定位高亮位置

## Projects

Project：

```text
Project Name
Description
Papers
Knowledge Cards
```

Project 作为论文和知识卡片的上下文容器。

`对我的作用` 在 Paper 关联 Project 时读取 Project.description。

## 页面结构

```text
/
  library

/papers/:id
  paper detail

/papers/:id/read
  pdf reader

/cards
  knowledge cards list

/cards/:id
  knowledge card detail

/projects
  project list

/projects/:id
  project detail

/settings/paper-fields

/settings/ai-fields
```

## 目录结构

```text
src/
├─ app/
│  ├─ library/
│  │  └─ page.tsx
│  ├─ papers/
│  │  └─ [id]/
│  │     ├─ page.tsx
│  │     └─ read/
│  │        └─ page.tsx
│  ├─ cards/
│  │  ├─ page.tsx
│  │  └─ [id]/
│  │     └─ page.tsx
│  ├─ projects/
│  │  ├─ page.tsx
│  │  └─ [id]/
│  │     └─ page.tsx
│  ├─ settings/
│  │  ├─ paper-fields/
│  │  │  └─ page.tsx
│  │  └─ ai-fields/
│  │     └─ page.tsx
│  ├─ layout.tsx
│  └─ page.tsx
│
├─ components/
│  ├─ layout/
│  │  ├─ AppShell.tsx
│  │  ├─ Sidebar.tsx
│  │  └─ TopBar.tsx
│  ├─ papers/
│  │  ├─ AddPaperDialog.tsx
│  │  ├─ LibraryTable.tsx
│  │  ├─ PaperFilters.tsx
│  │  ├─ PaperHeader.tsx
│  │  ├─ PaperMetadata.tsx
│  │  ├─ ReadingStatus.tsx
│  │  ├─ AIFieldList.tsx
│  │  ├─ AIFieldItem.tsx
│  │  └─ MyNotesEditor.tsx
│  ├─ reader/
│  │  ├─ PDFViewer.tsx
│  │  ├─ PDFToolbar.tsx
│  │  ├─ SelectionMenu.tsx
│  │  └─ HighlightList.tsx
│  ├─ cards/
│  │  ├─ KnowledgeCardItem.tsx
│  │  ├─ KnowledgeCardList.tsx
│  │  └─ KnowledgeCardDetail.tsx
│  ├─ projects/
│  │  ├─ ProjectList.tsx
│  │  ├─ ProjectDetail.tsx
│  │  ├─ ProjectPaperList.tsx
│  │  └─ ProjectCardList.tsx
│  ├─ settings/
│  │  ├─ PaperFieldsSettings.tsx
│  │  ├─ AIFieldsSettings.tsx
│  │  └─ FieldDefinitionEditor.tsx
│  └─ ui/
│
├─ features/
│  ├─ papers/
│  │  ├─ parse-paper.ts
│  │  ├─ paper-service.ts
│  │  └─ paper-types.ts
│  ├─ ai-fields/
│  │  ├─ run-ai-field.ts
│  │  ├─ run-paper-analysis.ts
│  │  └─ field-definition-service.ts
│  ├─ highlights/
│  │  └─ highlight-service.ts
│  ├─ knowledge-cards/
│  │  └─ knowledge-card-service.ts
│  └─ projects/
│     └─ project-service.ts
│
├─ lib/
│  ├─ db/
│  │  ├─ schema.ts
│  │  └─ client.ts
│  ├─ ai/
│  │  ├─ client.ts
│  │  └─ prompts.ts
│  ├─ pdf/
│  │  └─ parser.ts
│  └─ utils/
│
├─ types/
│  ├─ paper.ts
│  ├─ project.ts
│  ├─ highlight.ts
│  ├─ knowledge-card.ts
│  └─ ai-field.ts
│
└─ config/
   ├─ default-ai-fields.ts
   └─ default-paper-types.ts
```

目录职责：

```text
app/         页面、路由、页面级数据加载
components/  UI 与可复用交互
features/    业务逻辑
lib/         数据库、AI、PDF 等基础能力
types/       核心业务类型
config/      默认配置
```

## 用户链路

```text
1. Add Paper
2. Paste URL / Upload PDF
3. Parse Metadata
4. Save Paper
5. Run enabled AI Fields
6. Open Paper Detail
7. Edit Metadata / AI Fields
8. Open PDF
9. Highlight / Add Note
10. Make Card
11. Save Knowledge Card
12. Associate Paper / Card with Project
13. Open Card later
14. Jump back to source PDF
```

## 实施顺序

### Phase 1

```text
Paper CRUD
Library
Paper Detail
Add Paper
Metadata parsing
Dynamic AI Fields
AI Field edit / regenerate
Paper Fields Settings
AI Fields Settings
```

### Phase 2

```text
PDF Reader
Highlight
Highlight → PDF page jump
Notes
```

### Phase 3

```text
Knowledge Cards
Make Card
Knowledge Card Detail
Open in PDF
```

### Phase 4

```text
Projects
Paper ↔ Project
KnowledgeCard ↔ Project
Project-aware 对我的作用
```

## 待做

按上述 Phase 顺序推进；每个 Phase 完成后根据实际使用结果更新下一阶段范围。

## 文档维护规范

- 架构、数据模型、目录结构、核心交互发生变化时必须同步更新本文件。
- 本文件只描述当前有效状态与待做，不记录历史过程、废弃方案或排坑过程。
- 历史记录如需保留，统一放 `docs/archive/<topic>-YYYY-MM.md`。
- 未在本文件中定义的新模块或明显扩展需求，不由 coding agent 自行增加。
