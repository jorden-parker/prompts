# Prompt: Audit Claude Code Configuration for System Prompt & Context Bloat

## Recommended Model & Setup

- **Model:** **Opus** (e.g. Opus 5.5) in a **fresh session**.
  - Auditing config is a judgment task (distinguishing genuinely unused tools from ones quietly needed by plugins, hooks, or subagents, and sticking to real `settings.json` keys).
  - **Sonnet** works if you only want a read-only report and plan to apply edits manually.
  - Avoid **Haiku** for config audits.
- **Pre-step (capture `/context`):**
  - **Automatic via the local web UI (easiest):** run `./prompts-ui`, select this prompt, and click **Run `/context` automatically** (runs `claude -p "/context" --no-session-persistence` locally in ~1s with 0 tokens, formats the output inside `<context_baseline>...</context_baseline>`, and makes **Copy Prompt** ready in one click).
  - **Automatic from the terminal (global-only baseline, ~1s, 0 tokens):**
    ```bash
    (cd "$(mktemp -d)" && claude -p "/context" --no-session-persistence) | pbcopy
    ```
  - **Manual inside Claude Code:** start Claude from an empty directory (`mkdir -p /tmp/cc-audit && cd /tmp/cc-audit && claude --model opus`) for a global-only baseline — or inside a specific repo for repo + global — then run `/context` and copy the output.

### Quick Terminal Usage

Inside Claude Code (after copying `/context` output with `Cmd+C`):

```text
Read ~/prompts/claude-code-context-audit.md and follow the prompt inside it using this /context baseline:

<Cmd+V>
```

Or copy just the prompt block to your clipboard on macOS:

```bash
awk '/^```markdown$/{f=1;next} /^```$/{f=0} f' ~/prompts/claude-code-context-audit.md | pbcopy
```

## Prompt

```markdown
Audit my Claude Code configuration to reduce system prompt / baseline context bloat by disabling or deferring tools, MCP servers, plugins, and skills I don't actually use.

Do NOT edit any files yet. Inspect first, then give me a ranked recommendation table and wait for my approval.

Scope: **Global user config only** (`~/.claude/settings.json`, `~/.claude.json`, `~/.claude/CLAUDE.md`, `~/.claude/{skills,commands,agents}`). Do not edit any repository-level `.claude/` files — if a global MCP server or plugin is only used in 1–2 specific repos, recommend removing it from global config and note which repo's `.mcp.json` / `.claude/settings.local.json` it belongs in.
*(If I run this inside a repo and ask for repo scope too, also inspect `.claude/settings.json`, `.claude/settings.local.json`, `.mcp.json`, `CLAUDE.md`, and `.claude/{skills,commands,agents}`.)*

Baseline `/context` output:
<paste /context output here>

### What to inspect
1. **Configuration & always-loaded files**
   - `~/.claude/settings.json` and `~/.claude.json` (especially global `mcpServers`, `enabledPlugins`, `permissions.deny`, and `env` such as `ENABLE_TOOL_SEARCH`)
   - `~/.claude/CLAUDE.md` (and any `@` imports)
   - Custom skills, commands, and agents in `~/.claude/{skills,commands,agents}`
   - *(Only if repo scope is requested)* project `.claude/settings.json`, `.claude/settings.local.json`, `.mcp.json`, `CLAUDE.md`, and `.claude/{skills,commands,agents}`
2. **Actual tool usage across all projects (evidence, not guesses)**
   - Run a small read-only `node` or `python3` one-liner over my recent session transcripts in `~/.claude/projects/` (last 30 days) to count `tool_use` calls by tool name (built-in tools, `mcp__*` servers/tools, `Skill`, `Agent`) **and** how many distinct projects used each MCP server/plugin. Only aggregate counts — do not print transcript contents.
3. **Dependency cross-check**
   - Check enabled plugin manifests, hooks, and subagent definitions before suggesting disabling any tool, so we don't break active plugins, hooks, or subagents (e.g., `Agent`, `Skill`, `AskUserQuestion`, core file/search tools).

### Levers to consider (use only real Claude Code config mechanisms)
- **Built-in tools:** Bare tool names in `permissions.deny` (e.g. `"NotebookEdit"`, `"CronCreate"`, `"EnterWorktree"`) to prune unused schemas from the system prompt. Note which tools are already deferred via Tool Search vs. loaded eagerly.
- **MCP servers:** Remove unused global servers from `~/.claude.json`, move repo-specific ones out of global config into individual repos' `.mcp.json`, deny unused servers/tools via `permissions.deny` (`"mcp__<server>"`), and verify `ENABLE_TOOL_SEARCH` is not disabled (`false`).
- **Plugins:** Disable unused entries in `enabledPlugins`.
- **Skills / commands:** Add `disable-model-invocation: true` to manual-only skills so their descriptions drop out of the system prompt while remaining callable via `/name`.
- **Memory (`CLAUDE.md`):** Flag large procedural sections that would be better moved into on-demand skills.

### Output format
1. **Top context hogs** (ranked by estimated token savings from `/context` + file sizes).
2. **Usage matrix** of configured tools/MCP servers/skills/plugins vs. 30-day call count and distinct project count.
3. **Proposed changes** grouped by risk (`Safe / zero-impact`, `Move from global to repo scope`, `Needs your call`), showing the exact file and diff/snippet for each.
4. Once I approve specific items, apply only those edits, validate the JSON, and tell me what to verify after restarting (`/context` and `/doctor`).
```

## Notes & Verification

- **Bare tool names prune schemas:** Adding a bare tool name like `"NotebookEdit"` to `permissions.deny` omits its tool definition from the prompt; scoped rules like `"Bash(rm *)"` only restrict matching calls while keeping the `Bash` schema loaded.
- **Focus on eagerly loaded items first:** Built-in tools and MCP tools already deferred behind Tool Search cost very little until loaded. Prioritize whatever `/context` reports as eagerly loaded (`System tools`, non-deferred `MCP tools`, `Skills`, `Memory files`).
- **Cross-repo safety:** Because `~/.claude/projects/` spans every repository on the machine, the 30-day transcript scan catches tools you use in other repos even when you launch Claude from `/tmp/cc-audit`.
- **Verify after applying:** Restart Claude Code in `/tmp/cc-audit` (and in a typical repo) and run `/context` (to confirm the token drop) and `/doctor` (to confirm valid configuration).
