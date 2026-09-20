import {
  ensureDefaultFieldDefinitions,
  listFieldDefinitions,
} from "@/features/ai-fields/field-definition-service";
import { AIFieldsSettings } from "@/components/settings/AIFieldsSettings";
import { DatabaseStaleNotice } from "@/components/ui/database-stale-notice";
import { tryDatabaseReadState } from "@/lib/db/client";
import { DatabaseUnavailable } from "@/components/ui/database-unavailable";

export const dynamic = "force-dynamic";

export default async function AIFieldsSettingsPage() {
  const read = await tryDatabaseReadState(listFieldDefinitions);
  if (read.unavailable) return <DatabaseUnavailable />;
  const { result: initialFields, stale } = read;
  let fields = initialFields;
  if (fields.length === 0) {
    await ensureDefaultFieldDefinitions();
    fields = await listFieldDefinitions();
  }

  return <div className="space-y-4">
    {stale && <DatabaseStaleNotice />}
    <AIFieldsSettings fields={fields} />
  </div>;
}
