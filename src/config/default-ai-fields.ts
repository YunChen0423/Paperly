import type { FieldDefinitionType } from "@/types/ai-field";

export type DefaultAIField = {
  name: string;
  prompt: string;
  type: FieldDefinitionType;
  order: number;
};

export const DEFAULT_AI_FIELDS: DefaultAIField[] = [
  {
    name: "一句话总结",
    type: "short_text",
    order: 0,
    prompt: "用一句简洁中文总结这篇论文最值得记住的内容。不要复述标题，不要写背景性废话。",
  },
  {
    name: "核心问题",
    type: "long_text",
    order: 1,
    prompt:
      "说明这篇论文真正试图解决的问题，包括：问题是什么、为什么值得解决、现有方式的主要不足。避免机械复述 Abstract。",
  },
  {
    name: "核心贡献",
    type: "long_text",
    order: 2,
    prompt:
      "总结这篇论文相较已有工作真正新增的内容。优先说明提出了什么新设计、方法、系统或框架，与现有工作相比改变了什么，以及最重要的贡献是什么。避免重复完整论文内容。",
  },
  {
    name: "使用方法",
    type: "long_text",
    order: 3,
    prompt:
      "解释作者具体如何完成这项工作。根据论文内容优先按“输入 → 方法/流程 → 输出”或“问题 → 方法 → 实施过程”表达，重点描述实际采用的方法、工具、设计流程或系统机制。",
  },
  {
    name: "实验与验证",
    type: "long_text",
    order: 4,
    prompt:
      "总结作者如何验证设计、方法、工具或系统。根据论文实际内容提取用户实验、可用性测试、设计验证、Prototype Evaluation、Controlled Experiment、Deployment、Comparative Study、Case Study、Quantitative Evaluation、Qualitative Evaluation 等实际采用的验证方式及关键结论。",
  },
  {
    name: "对我的作用",
    type: "long_text",
    order: 5,
    prompt:
      "总结这篇论文对用户当前工作的具体价值：为什么值得读、可以借鉴什么、哪些设计/方法/工具/实验方式/框架可以复用、对当前 Project 有什么具体帮助。如果 Paper 已关联 Project，结合 Project.description 分析。",
  },
];
