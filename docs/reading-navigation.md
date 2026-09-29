# Reading navigation and Chinese PDF translation

## Reader

The small floating button at the left of the PDF opens the navigator. It stays in place while scrolling. Tabs switch between a searchable outline and a visual framework. Escape, clicking outside, or selecting a destination closes the panel. Both PDF panes navigate together.

Native PDF bookmarks take priority. Without them, text size/numbered headings are used; documents without extractable headings fall back to page navigation. Heading detection is heuristic, and scanned PDFs require OCR before meaningful chapter recognition. The outline is a compact hierarchy: headings with children can be expanded/collapsed, and a navigation jump briefly highlights the destination band in both panes.

The framework is deliberately not another chapter list. The AI button uses page-labelled excerpts spanning the paper to reconstruct the author's argumentative path: gap/context, question, claim, design/method, evidence, findings, contribution and limitations. Connectors explain how one step leads to the next, and every node links back to a representative physical PDF page. Generated version-2 results are stored in `papers.ai_values` and reused for the same PDF source; older directory-like caches are ignored. It is an AI interpretation based on excerpts, not a verified exhaustive account of the paper.

Before sending framework requests, extracted PDF text is stripped of invalid control/surrogate characters. The request samples every page within a 16,000-character context budget to avoid compatible gateways truncating large JSON bodies.

## Translation

The previous implementation used PDFMathTranslate 1.9.11 with Argos offline translation. The new high-quality option uses the already-installed PDFMathTranslate OpenAI-compatible adapter with its BabelDOC layout engine and an academic Chinese prompt. It preserves formula placeholders and asks for faithful terminology and claims rather than a summary.

References:
- https://github.com/funstory-ai/BabelDOC
- https://github.com/PDFMathTranslate-next/PDFMathTranslate-next

The newer PDFMathTranslate-next is also based on BabelDOC. This implementation reuses the project's tested installed engine rather than requiring a new runtime. This does not establish parity with Doubao; evaluate representative paper pages for terminology, fluency, numbers/negation, and layout before claiming equivalent quality.

Use the dropdown beside the translation icon to choose either local Qwen or Hunyuan Hy-MT2-Pro. Local mode keeps body text on the machine and consumes no API tokens. Hunyuan mode sends extracted paragraphs to Tencent TokenHub and consumes its quota. Existing PDFs are not bulk retranslated. Automatic translation follows `PDF_TRANSLATION_MODE`, which defaults to `local`.

Optional environment variables (see `.env.example`):
- `PDF_TRANSLATION_MODE`: `local` or `hunyuan`.
- `PDF_TRANSLATION_LOCAL_MODEL`, `OLLAMA_BASE_URL`: local Qwen settings.
- `HUNYUAN_API_KEY`, `HUNYUAN_BASE_URL`, `HUNYUAN_MODEL`: Tencent TokenHub settings.

The two translated PDFs are saved independently in the existing storage backend. Their URLs, source PDF, engine fingerprints and completion times are recorded in `papers.ai_values`. The dropdown marks generated variants, and selecting one reads the saved PDF without calling its model again. A failed run leaves every saved variant intact. Translation jobs remain process-local; restarting the dev server interrupts them.

Run `sh scripts/setup-pdf-translator.sh` once on every persistent worker to prepare the PDF layout runtime and Chinese font in Paperly's ignored `.local-pdf2zh` directory. Local Qwen also requires `sh scripts/setup-local-translator.sh`.

## Source normalization

Import, save, and read paths normalize recognized conference names (including `CHI’26`, `CHI2026`, and long ACM proceedings titles) to `CHI 2026`. Unknown journal/custom names are preserved. Read-time normalization fixes existing card/filter displays without a bulk database migration.

## Verification

`node scripts/test-reading-navigation.mjs` checks normalization, heading recognition, PDF bookmark destinations, scanned/empty fallback, and cancellation. Also run `npm run typecheck` and `npm run lint`.

This branch is based on the committed R2 branch; the invite-only account changes remain in the separate Git stash and are not part of this branch.
