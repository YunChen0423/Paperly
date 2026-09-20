import { BASE_PAPER_FIELDS, type BaseFieldKey } from "@/config/base-paper-fields";

export type PaperFieldDisplay = {
  key: BaseFieldKey;
  label: string;
  visible: boolean;
};

const STORAGE_KEY = "paperly.paper-fields";

type StoredConfig = {
  key: BaseFieldKey;
  label?: string;
  visible?: boolean;
}[];

export function loadPaperFieldsDisplay(): PaperFieldDisplay[] {
  if (typeof window === "undefined") {
    return BASE_PAPER_FIELDS.map((field) => ({
      key: field.key,
      label: field.label,
      visible: true,
    }));
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultDisplay();
    const stored = JSON.parse(raw) as StoredConfig;

    const result: PaperFieldDisplay[] = stored.map((item) => {
      const base = BASE_PAPER_FIELDS.find((field) => field.key === item.key);
      return {
        key: item.key,
        label: item.label ?? base?.label ?? item.key,
        visible: item.visible ?? true,
      };
    });

    for (const field of BASE_PAPER_FIELDS) {
      if (!result.some((item) => item.key === field.key)) {
        result.push({ key: field.key, label: field.label, visible: true });
      }
    }
    return result;
  } catch {
    return defaultDisplay();
  }
}

export function savePaperFieldsDisplay(fields: PaperFieldDisplay[]): void {
  if (typeof window === "undefined") return;
  const stored: StoredConfig = fields.map((field) => ({
    key: field.key,
    label: field.label,
    visible: field.visible,
  }));
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
}

export function resetPaperFieldsDisplay(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(STORAGE_KEY);
}

function defaultDisplay(): PaperFieldDisplay[] {
  return BASE_PAPER_FIELDS.map((field) => ({
    key: field.key,
    label: field.label,
    visible: true,
  }));
}
