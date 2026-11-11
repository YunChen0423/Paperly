export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type GenerateOptions = {
  timeoutMs?: number;
  temperature?: number;
  maxTokens?: number;
  thinking?: "disabled" | "enabled";
  quotaUserId?: string;
};

import { authEnabled } from "@/lib/auth/server";
import { getAdminClient, getServerClient } from "@/lib/db/client";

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
export async function consumeAiQuota(quotaUserId?: string): Promise<void> {
  if (!authEnabled()) return;
  const client = quotaUserId ? getAdminClient() : await getServerClient();
  const { error } = quotaUserId
    ? await client.rpc("consume_ai_quota_for_user", { target_user: quotaUserId })
    : await client.rpc("consume_ai_quota", {});
  if (error) throw new Error("今日 AI 使用额度已用完，或账号没有使用权限");
}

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
  const configuredModel = process.env.OPENAI_MODEL;
  // Keep existing deployments that still carry the former Pro setting on the
  // faster Flash tier without preventing an explicit different model choice.
  const model = baseUrl.includes("api.deepseek.com") && (!configuredModel || configuredModel === "deepseek-v4-pro")
    ? "deepseek-v4-flash"
    : configuredModel || "gpt-4o-mini";

  await consumeAiQuota(options.quotaUserId);

  const response = await fetch(`${baseUrl}/chat/completions`, {
    signal: options.timeoutMs ? AbortSignal.timeout(options.timeoutMs) : undefined,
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
      max_tokens: options.maxTokens ?? 1200,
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
