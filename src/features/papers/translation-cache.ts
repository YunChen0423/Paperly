export type TranslationMode = "local" | "hunyuan";

export type CachedTranslation = {
  mode: TranslationMode;
  url: string;
  source: string;
  engine: string;
  completedAt: string;
};

export type TranslationVariants = Partial<Record<TranslationMode, CachedTranslation>>;

type AiValues = Record<string, string | string[]>;

function isTranslationMode(value: unknown): value is TranslationMode {
  return value === "local" || value === "hunyuan";
}

function inferLegacyMode(engine: unknown): TranslationMode | null {
  if (typeof engine !== "string") return null;
  if (engine.startsWith("hunyuan-")) return "hunyuan";
  if (engine.startsWith("ollama-")) return "local";
  return null;
}

export function readTranslationVariants(aiValues: AiValues): TranslationVariants {
  let variants: TranslationVariants = {};
  const encoded = aiValues.__translated_pdf_variants;
  if (typeof encoded === "string") {
    try {
      const parsed = JSON.parse(encoded) as Record<string, Partial<CachedTranslation>>;
      for (const mode of ["local", "hunyuan"] as const) {
        const value = parsed[mode];
        if (value && value.mode === mode && typeof value.url === "string" && typeof value.source === "string" && typeof value.engine === "string") {
          variants[mode] = { mode, url: value.url, source: value.source, engine: value.engine, completedAt: typeof value.completedAt === "string" ? value.completedAt : "" };
        }
      }
    } catch {
      variants = {};
    }
  }

  // Existing installations stored one translation only. Treat a valid local
  // or Hunyuan record as the first cached variant without re-running it.
  const legacyMode = inferLegacyMode(aiValues.__translated_pdf_engine);
  if (legacyMode && !variants[legacyMode] && aiValues.__translated_pdf_validation !== "invalid" && typeof aiValues.__translated_pdf_url === "string" && typeof aiValues.__translated_pdf_source === "string") {
    variants[legacyMode] = {
      mode: legacyMode,
      url: aiValues.__translated_pdf_url,
      source: aiValues.__translated_pdf_source,
      engine: aiValues.__translated_pdf_engine as string,
      completedAt: typeof aiValues.__translated_pdf_completed_at === "string" ? aiValues.__translated_pdf_completed_at : "",
    };
  }
  return variants;
}

export function validTranslationVariants(aiValues: AiValues, source: string | null): TranslationVariants {
  if (!source) return {};
  const variants = readTranslationVariants(aiValues);
  return Object.fromEntries(Object.entries(variants).filter(([, value]) => value?.source === source)) as TranslationVariants;
}

export function selectedTranslationMode(aiValues: AiValues): TranslationMode | null {
  const selected = aiValues.__translated_pdf_selected_mode;
  if (isTranslationMode(selected)) return selected;
  return inferLegacyMode(aiValues.__translated_pdf_engine);
}

export function encodeTranslationVariants(variants: TranslationVariants): string {
  return JSON.stringify(variants);
}
