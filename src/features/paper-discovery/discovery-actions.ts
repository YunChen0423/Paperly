"use server";

import { revalidatePath } from "next/cache";
import type { DiscoveryCadenceDays, PaperDiscoveryTaskInput } from "@/types/paper-discovery";
import * as service from "./discovery-service";

function validatedInput(input: PaperDiscoveryTaskInput): PaperDiscoveryTaskInput {
  const name = input.name.trim();
  const searchPrompt = input.search_prompt.trim();
  const criteria = input.classification_criteria.trim();
  if (!name || name.length > 80) throw new Error("任务名称需为 1–80 个字符");
  if (!searchPrompt || searchPrompt.length > 2000) throw new Error("搜索提示词需为 1–2000 个字符");
  if (!criteria || criteria.length > 3000) throw new Error("分类标准需为 1–3000 个字符");
  if (![3, 7].includes(input.cadence_days)) throw new Error("运行频率只能是每 3 天或每周");
  if (!Number.isInteger(input.paper_limit) || input.paper_limit < 1 || input.paper_limit > 20) {
    throw new Error("每次导入数量需为 1–20");
  }
  if (!/^[0-9a-f-]{36}$/i.test(input.project_id)) throw new Error("请选择目标 Project");
  return { ...input, name, search_prompt: searchPrompt, classification_criteria: criteria };
}

export async function createDiscoveryTaskAction(input: PaperDiscoveryTaskInput): Promise<void> {
  await service.createDiscoveryTask(validatedInput(input));
  revalidatePath("/settings/discovery");
}

export async function updateDiscoveryTaskAction(
  id: string,
  input: PaperDiscoveryTaskInput,
): Promise<void> {
  await service.updateDiscoveryTask(id, validatedInput(input));
  revalidatePath("/settings/discovery");
}

export async function setDiscoveryTaskEnabledAction(id: string, enabled: boolean): Promise<void> {
  await service.updateDiscoveryTask(id, { enabled });
  revalidatePath("/settings/discovery");
}

export async function deleteDiscoveryTaskAction(id: string): Promise<void> {
  await service.deleteDiscoveryTask(id);
  revalidatePath("/settings/discovery");
}

export async function runDiscoveryTaskAction(id: string) {
  const result = await service.runDiscoveryTask(id);
  revalidatePath("/settings/discovery");
  revalidatePath("/library");
  revalidatePath("/projects");
  return result;
}

export type { DiscoveryCadenceDays };
