export const AI_ACTIVITY_EVENT = "paperly:ai-activity";

export type AiActivityDetail = {
  id: string;
  active: boolean;
  label: string;
};

export function beginAiActivity(label: string): () => void {
  if (typeof window === "undefined") return () => undefined;
  const id = crypto.randomUUID();
  window.dispatchEvent(new CustomEvent<AiActivityDetail>(AI_ACTIVITY_EVENT, {
    detail: { id, active: true, label },
  }));
  return () => {
    window.dispatchEvent(new CustomEvent<AiActivityDetail>(AI_ACTIVITY_EVENT, {
      detail: { id, active: false, label },
    }));
  };
}
