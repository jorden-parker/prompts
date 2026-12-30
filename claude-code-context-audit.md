# Prompt: Audit Claude Code Configuration for System Prompt & Context Bloat

## Recommended Model & Setup

- **Model:** **Opus** (e.g. Opus 5.5) in a **fresh session** opened inside a repo you typically work in.
  - Auditing config is a judgment task (distinguishing genuinely unused tools from ones quietly needed by plugins, hooks, or subagents, and sticking to real `settings.json` keys).
  - **Sonnet** works if you only want a read-only report and plan to apply edits manually.
  - Avoid **Haiku** for config audits.
- **Pre-step (required):** Claude cannot run `/context` itself. Start a fresh session in a typical repo, run `/context`, and paste its output into the placeholder below.

## Prompt

```markdown
Audit my Claude Code configuration to reduce system prompt / baseline context bloat by disabling or deferring tools, MCP servers, plugins, and skills I don't actually use.

Do NOT edit any files yet. Inspect first, then give me a ranked recommendation table and wait for my approval.

Baseline `/context` output from this repo:
<paste /context output here>

### What to inspect
1. **Configuration & always-loaded files**
   - `~/.claude/settings.json` and `~/.claude.json` (especially global `mcpServers`, `enabledPlugins`, `permissions.deny`, and `env` such as `ENABLE_TOOL_SEARCH`)
   - Project `.claude/settings.json`, `.claude/settings.local.json`, `.mcp.json`
   - User and project `CLAUDE.md` files (and any `@` imports)
   - Custom skills, commands, and agents in `~/.claude/{skills,commands,agents}` and `.claude/{skills,commands,agents}`
2. **Actual tool usage (evidence, not guesses)**
   - Run a small read-only `node` or `python3` one-liner over my recent session transcripts in `~/.claude/projects/` (last 30 days) to count `tool_use` calls by tool name (built-in tools, `mcp__*` servers/tools, `Skill`, `Agent`). Only aggregate counts — do not print transcript contents.
3. **Dependency cross-check**
   - Check enabled plugin manifests, hooks, and subagent definitions before suggesting disabling any tool, so we don't break active plugins, hooks, or subagents (e.g., `Agent`, `Skill`, `AskUserQuestion`, core file/search tools).

### Levers to consider (use only real Claude Code config mechanisms)
- **Built-in tools:** Bare tool names in `permissions.deny` (e.g. `"NotebookEdit"`, `"CronCreate"`, `"EnterWorktree"`) to prune unused schemas from the system prompt. Note which tools are already deferred via Tool Search vs. loaded eagerly.
- **MCP servers:** Remove unused global servers from `~/.claude.json`, move repo-specific ones to project `.mcp.json`, deny unused servers/tools via `permissions.deny` (`"mcp__<server>"`), and verify `ENABLE_TOOL_SEARCH` is not disabled (`false`).
- **Plugins:** Disable unused entries in `enabledPlugins`.
- **Skills / commands:** Add `disable-model-invocation: true` to manual-only skills so their descriptions drop out of the system prompt while remaining callable via `/name`.
- **Memory (`CLAUDE.md`):** Flag large procedural sections that would be better moved into on-demand skills.

### Output format
1. **Top context hogs** (ranked by estimated token savings from `/context` + file sizes).
2. **Usage matrix** of configured tools/MCP servers/skills vs. 30-day call count.
3. **Proposed changes** grouped by risk (`Safe / zero-impact`, `Move to project scope`, `Needs your call`), showing the exact file and diff/snippet for each.
4. Once I approve specific items, apply only those edits, validate the JSON, and tell me what to verify after restarting (`/context` and `/doctor`).
```

## Notes & Verification

- **Bare tool names prune schemas:** Adding a bare tool name like `"NotebookEdit"` to `permissions.deny` omits its tool definition from the prompt; scoped rules like `"Bash(rm *)"` only restrict matching calls while keeping the `Bash` schema loaded.
- **Focus on eagerly loaded items first:** Built-in tools and MCP tools already deferred behind Tool Search cost very little until loaded. Prioritize whatever `/context` reports as eagerly loaded (`System tools`, non-deferred `MCP tools`, `Skills`, `Memory files`).
- **Verify after applying:** Restart Claude Code in the same repo and run `/context` (to confirm the token drop) and `/doctor` (to confirm valid configuration).
