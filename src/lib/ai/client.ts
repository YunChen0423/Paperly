export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type GenerateOptions = {
  temperature?: number;
  maxTokens?: number;
  thinking?: "disabled" | "enabled";
};

function safeModelText(value: string): string {
  // PDF text layers occasionally contain lone UTF-16 surrogates or control
  // characters. Some OpenAI-compatible gateways reject those even though
  // JSON.stringify can represent them, so normalise before building the body.
  return value
    .replace(/[\uD800-\uDFFF]/g, "�")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ")
    .normalize("NFC");
}

/**
 * OpenAI 兼容的统一文本生成入口。所有 AI 调用都应经由本函数，
 * 避免 UI / 业务层直接接触模型 API 与 Secret。
 */
export async function generateText(
  messages: ChatMessage[],
  options: GenerateOptions = {},
): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY 未配置");
  }

  const baseUrl = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(
    /\/+$/,
    "",
  );
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: messages.map((message) => ({ ...message, content: safeModelText(message.content) })),
      temperature: options.temperature ?? 0.3,
      ...(options.thinking && baseUrl.includes("api.deepseek.com") ? { thinking: { type: options.thinking } } : {}),
      ...(options.maxTokens ? { max_tokens: options.maxTokens } : {}),
    }),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`AI 请求失败 (${response.status}): ${detail.slice(0, 200)}`);
  }

  const data = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
  };

  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== "string" || content.trim() === "") {
    throw new Error("AI 返回内容为空");
  }

  return content.trim();
}
