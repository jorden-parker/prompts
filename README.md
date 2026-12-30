# prompts

Reusable prompts for Claude, with a zero-dependency local web viewer for browsing prompts, reading setup notes alongside them, filling placeholders, and copying only the prompt text.

## Local Web Viewer

No `npm install` or external dependencies required (Node 18+):

```bash
./prompts-ui
# or
npm start
```

- Opens a local viewer at `http://127.0.0.1:4321` (auto-discovers all `*.md` prompts in the repo).
- Separates the **Actual Prompt** (ready to copy with one click or `c`) from **Details & Usage Notes** (model recommendations, terminal commands, verification notes).
- Detects placeholders like `<paste /context output here>` so you can paste them in — or click **Run `/context` automatically** to execute `claude -p "/context" --no-session-persistence` locally (~1s, 0 tokens) and inject the formatted tables right into the prompt.
- Use `--no-open` or `--port <n>` to customize startup.

## Prompts

| Prompt | Purpose |
| --- | --- |
| [claude-code-context-audit.md](claude-code-context-audit.md) | Audit Claude Code config, MCP servers, plugins, skills, and usage history to disable unused tools and reduce system prompt context bloat |
| [multi-repo-api-mapping.md](multi-repo-api-mapping.md) | Caller-first, multi-phase workflow (Workdesk `/workdesk:doc` or repo files) to inventory web app API calls, map downstream backend contracts across shared or dedicated repos, and generate seed DBs & mocks |
| [react-api-type-extraction.md](react-api-type-extraction.md) | Detect every API call in a React/TS repo and extract response types via the TypeScript compiler, for automatic mock generation |
