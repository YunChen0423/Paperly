import { listProjects } from "@/features/projects/project-service";
import { ProjectList } from "@/components/projects/ProjectList";
import { DatabaseStaleNotice } from "@/components/ui/database-stale-notice";
import { tryDatabaseReadState } from "@/lib/db/client";
import { DatabaseUnavailable } from "@/components/ui/database-unavailable";

export const dynamic = "force-dynamic";

export default async function ProjectsPage() {
  const read = await tryDatabaseReadState(listProjects);
  if (read.unavailable) return <DatabaseUnavailable />;
  const { result: projects, stale } = read;

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-6">
      <h1 className="text-2xl font-bold">Projects</h1>
      {stale && <DatabaseStaleNotice />}
      <ProjectList projects={projects} />
    </div>
  );
}
