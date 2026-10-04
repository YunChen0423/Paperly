export const AI_SYSTEM_PROMPT =
  "你是一名专业的学术论文分析助手，负责从论文元数据或正文中提取、总结信息。回答使用中文，内容准确、克制，不编造论文中不存在的信息。";

export function buildMetadataExtractionPrompt(context: string, missingFields: string[] = []): string {
  return [
    "根据下面的论文页面/元数据信息，提取结构化元数据，并以 JSON 返回。",
    missingFields.length
      ? `这是补全重试。上一次仍缺少：${missingFields.join("、")}。请重新仔细检查全部信息，尤其补全这些字段。`
      : "请仔细检查全部信息，不要遗漏任何能够可靠识别的字段。",
    "",
    "要求：",
    "- title：论文正式标题",
    "- chinese_title：简洁自然的中文简要标题；无法判断则留空字符串",
    "- website_url：论文官网或 DOI 链接；只使用信息中明确出现的网址，没有则留空字符串",
    '- publication_source：会议、期刊或出版平台（如 "CHI 2026" / "DIS 2025" / "arXiv"），没有则留空字符串',
    "- published_at：论文正式发表日期；不要把会议举办日期或 PDF 创建时间当作发表日期，没有明确证据则留空字符串",
    "- keywords：论文原始关键词列表；没有则返回空数组，不要补造",
    '- paper_types：从 ["设计实践","用户洞察","工具方法论","文献综述"] 中选择最贴切的 1 个或多个。设计实践指具体设计/原型实践；用户洞察指用户、社区或社会行为研究；工具方法论指新工具或研究方法；文献综述指系统梳理已有研究。只要有摘要或正文，就至少选 1 个；完全没有内容时才返回空数组',
    "",
    "只返回 JSON，不要任何解释或代码块标记：",
    '{"title":"...","chinese_title":"...","website_url":"...","publication_source":"...","published_at":"...","keywords":[],"paper_types":[]}',
    "",
    `--- 信息 ---`,
    context,
  ].join("\n");
}

export function buildChineseTitlePrompt(title: string): string {
  return [
    "为下面的论文标题生成一个中文简要标题。",
    "要求：用于快速理解论文主题，简洁自然，不要求逐字翻译。",
    "只返回中文标题本身，不要任何解释。",
    "",
    `论文标题：${title}`,
  ].join("\n");
}

export function buildMakeCardPrompt(sourceText: string): string {
  return [
    "基于下面这段论文原文，生成一张知识卡片。",
    "",
    "要求：",
    "- title：一句话标题，概括核心要点",
    "- content：用中文总结这段文字的关键信息、结论或价值，2-5 句话",
    "",
    "只返回 JSON，不要任何解释或代码块标记：",
    '{"title":"...","content":"..."}',
    "",
    `--- 原文 ---`,
    sourceText,
  ].join("\n");
}
