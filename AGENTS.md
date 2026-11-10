<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Git workflow

- Never develop features, fixes, refactors, or other product changes directly on `main`.
- Before changing product code, update local `main` from `origin/main`, then create a dedicated branch from that updated commit.
- Use a separate branch for every independently scoped change. Agent-created branches should use the `codex/` prefix unless the user requests another name.
- Run the relevant checks on the feature branch. Commit and push that branch before merging it into `main`.
- Merge into `main` only after the user explicitly asks for or confirms the merge. A request to implement or push a change does not by itself authorize a direct commit or merge to `main`.
- If work is unexpectedly found on `main`, stop before editing and create a branch; do not justify skipping the branch because development already started on `main`.
