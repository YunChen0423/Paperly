import { getServerClient } from "@/lib/db/client";
import { TABLES, type ProjectRow } from "@/lib/db/schema";
import type { Project, ProjectInput } from "@/types/project";

export async function listProjects(): Promise<Project[]> {
  const client = await getServerClient();
  const { data, error } = await client
    .from(TABLES.projects)
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function getProject(id: string): Promise<Project | null> {
  const client = await getServerClient();
  const { data, error } = await client
    .from(TABLES.projects)
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ?? null;
}

export async function createProject(input: ProjectInput): Promise<Project> {
  const client = await getServerClient();
  const { data, error } = await client
    .from(TABLES.projects)
    .insert({ name: input.name, description: input.description ?? null })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function updateProject(
  id: string,
  input: Partial<ProjectInput>,
): Promise<Project> {
  const client = await getServerClient();
  const patch: Partial<ProjectRow> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.description !== undefined) patch.description = input.description;

  const { data, error } = await client
    .from(TABLES.projects)
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function deleteProject(id: string): Promise<void> {
  const client = await getServerClient();
  const { error } = await client.from(TABLES.projects).delete().eq("id", id);
  if (error) throw new Error(error.message);
}
