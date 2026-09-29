import { getServerClient } from "@/lib/db/client";
import { TABLES, type FieldDefinitionRow } from "@/lib/db/schema";
import type { FieldDefinition, FieldDefinitionInput } from "@/types/ai-field";
import { DEFAULT_AI_FIELDS } from "@/config/default-ai-fields";

export async function listFieldDefinitions(): Promise<FieldDefinition[]> {
  const client = await getServerClient();
  const { data, error } = await client
    .from(TABLES.fieldDefinitions)
    .select("*")
    .order("order", { ascending: true });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function getFieldDefinition(
  id: string,
): Promise<FieldDefinition | null> {
  const client = await getServerClient();
  const { data, error } = await client
    .from(TABLES.fieldDefinitions)
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ?? null;
}

/**
 * 首次运行时种子化默认 AI Fields。只在表为空时执行，不覆盖已有配置。
 */
export async function ensureDefaultFieldDefinitions(): Promise<void> {
  const client = await getServerClient();
  const { count, error } = await client
    .from(TABLES.fieldDefinitions)
    .select("*", { count: "exact", head: true });
  if (error) throw new Error(error.message);
  if ((count ?? 0) > 0) return;

  const rows = DEFAULT_AI_FIELDS.map((field) => ({
    name: field.name,
    prompt: field.prompt,
    type: field.type,
    enabled: true,
    order: field.order,
  }));
  const { error: insertError } = await client.from(TABLES.fieldDefinitions).insert(rows);
  if (insertError) throw insertError;
}

export async function createFieldDefinition(
  input: FieldDefinitionInput,
): Promise<FieldDefinition> {
  const client = await getServerClient();
  const { data, error } = await client
    .from(TABLES.fieldDefinitions)
    .insert({
      name: input.name,
      prompt: input.prompt,
      type: input.type,
      enabled: input.enabled ?? true,
      order: input.order ?? 0,
    })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function updateFieldDefinition(
  id: string,
  input: Partial<FieldDefinitionInput>,
): Promise<FieldDefinition> {
  const client = await getServerClient();
  const patch: Partial<FieldDefinitionRow> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.prompt !== undefined) patch.prompt = input.prompt;
  if (input.type !== undefined) patch.type = input.type;
  if (input.enabled !== undefined) patch.enabled = input.enabled;
  if (input.order !== undefined) patch.order = input.order;

  const { data, error } = await client
    .from(TABLES.fieldDefinitions)
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function deleteFieldDefinition(id: string): Promise<void> {
  const client = await getServerClient();
  const { error } = await client.from(TABLES.fieldDefinitions).delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export async function reorderFieldDefinitions(orderedIds: string[]): Promise<void> {
  const client = await getServerClient();
  for (let index = 0; index < orderedIds.length; index++) {
    const { error } = await client
      .from(TABLES.fieldDefinitions)
      .update({ order: index })
      .eq("id", orderedIds[index]);
    if (error) throw new Error(error.message);
  }
}
