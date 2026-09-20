import { listPapers } from "@/features/papers/paper-service";
import { listProjects } from "@/features/projects/project-service";
import { LibraryWorkspace } from "@/components/papers/LibraryWorkspace";
import { DatabaseStaleNotice } from "@/components/ui/database-stale-notice";
import { tryDatabaseReadState } from "@/lib/db/client";
import { DatabaseUnavailable } from "@/components/ui/database-unavailable";

export const dynamic = "force-dynamic";

export default async function LibraryPage() {
  const read = await tryDatabaseReadState(() => Promise.all([
    listPapers(),
    listProjects(),
  ]));
  if (read.unavailable) return <DatabaseUnavailable />;
  const { result: [papers, projects], stale } = read;

  return <>{stale && <div className="mx-auto max-w-6xl px-6 pt-3"><DatabaseStaleNotice /></div>}<LibraryWorkspace papers={papers} projects={projects} /></>;
}
