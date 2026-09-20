"use server";

import { revalidatePath } from "next/cache";
import * as projectService from "./project-service";
import type { ProjectInput } from "@/types/project";

export async function createProjectAction(input: ProjectInput): Promise<string> {
  const project = await projectService.createProject(input);
  revalidatePath("/projects");
  return project.id;
}

export async function updateProjectAction(
  id: string,
  input: Partial<ProjectInput>,
): Promise<void> {
  await projectService.updateProject(id, input);
  revalidatePath("/projects");
  revalidatePath(`/projects/${id}`);
}

export async function deleteProjectAction(id: string): Promise<void> {
  await projectService.deleteProject(id);
  revalidatePath("/projects");
}
