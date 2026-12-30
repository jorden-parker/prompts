# Prompt: Map Multi-Repo APIs (Caller-First) for Seed DB & Mocks

> **Intended for use with the `workdesk` Claude Code plugin** (`/workdesk:doc`, `/workdesk:plan`, `/workdesk:build`, and optionally `/workdesk:tool` or `/workdesk:epic`). A plain repo-files fallback is also included below if you run this without Workdesk.

## Recommended Model, Setup & Workflow

The biggest mistake when mapping APIs across multiple repos is telling Claude *"explore repos A, B, and C and document their APIs."* That burns huge context on endpoints your web app never calls, and causes Claude to summarize vaguely instead of capturing exact shapes.

Instead, work **caller-first** across three phases, saving each output as a reusable contract doc so you can plan and build the seed DB and mocks in a clean session.

### Recommended starting model

| Phase | With `workdesk` plugin | Why |
| --- | --- | --- |
| **Phase 1 — Caller inventory** (`/workdesk:doc`) | **Sonnet** in a fresh session (`claude --model sonnet`) | `/workdesk:doc` runs on Sonnet anyway; starting on Sonnet avoids paying an Opus cold-cache turn up front. *(Invoking `/workdesk:doc` from an existing Opus session also works — the skill switches to Sonnet automatically.)* |
| **Phase 2 — Per-service contracts** (`/workdesk:doc`) | **Sonnet** (use `/clear` between large repos if context passes ~80–100k) | Each run only needs `#doc:<inventory-id>` plus one downstream repo. Staying on Sonnet keeps tracing cheap while verifying exact serializers/DTOs directly. |
| **Phase 3 — Seed DB & mocks** (`/workdesk:plan` → `/workdesk:build`) | **Opus** in a fresh session (`claude --model opus`) | Designing relational seed fixtures, cross-endpoint FK invariants, and edge cases benefits from Opus judgment. Once `/workdesk:plan` saves, Workdesk's Baton Pass hands off to `/workdesk:build` on **Haiku** (escalating hard steps to Opus and finishing with a read-only Sonnet verifier). |

*(If using the **Repo-Files** fallback without Workdesk: start Phases 1–2 on **Sonnet** or **Opus** with read-only subagents, and start Phase 3 in a fresh **Opus** session.)*

### What to expect

- **Phase 1 (`/workdesk:doc` on `<web-app>`):** Strictly read-only — no repo edits, installs, builds, or tests. Claude runs `workdesk list` to check existing docs/tools/epics, traces all outbound API calls in `<web-app>`, saves the doc via `workdesk save`, opens it in the Workdesk app, and prints its `#doc:<inventory-id>` and path. Review the endpoint list before moving to Phase 2.
- **Phase 2 (`/workdesk:doc` per downstream service):** Also strictly read-only. For each service repo, Claude checks OpenAPI/GraphQL/Protobuf/Pact specs first if present, traces each called endpoint from route to serializer, records the repo's `Verified commit`, and marks dynamic/unverified fields `UNKNOWN` instead of guessing.
  - Shared backend docs land in `~/Documents/Workdesk/Projects/<service-repo>/Codebase docs/` (`--for none`) so any tool, epic, or web app can cite `#doc:<service-id>`.
  - Tool-specific docs land in `~/Documents/Workdesk/Tools/<tool>/Codebase docs/` when `--for "#tool:<id>"` is passed.
  - Later, if a backend changes, run `/workdesk:doc refresh <service-id>` to check for drift against the recorded `Verified commit` instead of re-exploring from scratch.
- **Phase 3 (`/workdesk:plan` → `/workdesk:build`):** `/workdesk:plan` reads only the cited `#doc:` contracts (no backend repo re-scanning unless a needed field was `UNKNOWN`), may ask a couple of scoping questions (seed format, DB/mock library, fixture size), and saves a standalone plan. Accepting Baton Pass (or running `/clear` then `/workdesk:build <plan-id>`) executes the plan in `<web-app>` on Haiku and runs an independent Sonnet verification pass at the end.

### 1. Give Claude read access to the downstream repos

Launch Claude Code from a parent folder containing all repos, or run from your web app repo with `--add-dir` (on Sonnet for Phases 1–2):

```bash
claude --model sonnet --add-dir ../service-a --add-dir ../service-b
```

Or add repos inside an existing session:

```text
/add-dir ../service-a
/add-dir ../service-b
```

*(Optional: if you'll do ongoing cross-repo work on this app, register it once with `/workdesk:tool` or `/workdesk:epic` listing the web app and downstream repo paths under `## Repositories` so `/workdesk:doc` can auto-discover them.)*

### 2. Choose where to store the contract docs

Pick one storage target before starting:

- **Workdesk (`workdesk` plugin — `/workdesk:doc`, recommended):** Zero git noise across repos, tracks `Verified commit` per repo for `/workdesk:doc refresh <id>`, and feeds straight into `/workdesk:plan` → `/workdesk:build` via `#doc:<id>`.
  - **Shared backend repos (used by multiple tools/epics):** Save each downstream service's contract doc **scoped to that single backend repo** (`--for none`, `## Epic or tool` set to `None.`, only that service repo in `## Repositories`). Workdesk files it under `Projects/<service-repo>/Codebase docs/` so any tool, epic, or web app can cite `#doc:<service-id>` and refresh it independently.
  - **Caller inventory / tool-specific docs:** Pass `--for "#tool:<id>"` (or `--for "#epic:<id>"`) explicitly on `workdesk save` so Workdesk files it under `Tools/<tool>/Codebase docs/` (writing `#tool:<id>` in `## Epic or tool` without `--for` can leave multi-repo docs in `Personal/Codebase docs/`).
- **Committed in the web app repo (`seed/contracts/` or `mocks/contracts/`):** Best when teammates share the contracts or seed scripts/tests directly import generated types/schemas from the same folder.
- **Local-only in the web app repo (`.contracts/` listed in `.git/info/exclude`):** Best for one-off seed generation without modifying `.gitignore` or committing cross-service internal API details.

### 3. Run the three phases in order

1. **Phase 1 (web app repo, Sonnet):** Trace every outbound API call and save the caller inventory (`#doc:<inventory-id>` or `api-inventory.md`). Review it before moving on.
2. **Phase 2 (with backend repos attached, Sonnet):** Inspect each downstream repo read-only (one `/workdesk:doc` or one subagent per service), tracing each called endpoint from route to serializer.
3. **Phase 3 (fresh session / after `/clear`, Opus):** Point Claude **only** at the saved inventory and contract docs to plan and generate the seed dataset and mock handlers.

## Prompts

### Workdesk Workflow (Recommended for Cross-Repo)

Use this workflow when you want reusable, refreshable `#doc:` contracts outside any repo's git tree—including when downstream backend repos are shared across multiple tools or epics.

#### Phase 1 — Outbound API inventory (`/workdesk:doc`)

Run from the web app repo (optionally referencing an existing `#tool:<tool-id>` or `#epic:<epic-id>`):

```markdown
/workdesk:doc Outbound API inventory for <web-app> (for #tool:<tool-id>)

Inspect only <web-app> right now (do not explore backend repos yet) and trace all outbound API calls it makes (fetch, axios, SDK clients, GraphQL queries/mutations, server actions, BFF routes).

Group `## How it works` by downstream service/base URL. For each call include:
- HTTP method + path (or GraphQL operation name)
- Caller location (`file:line`) in `## Key files and symbols`
- Query params, path params, request headers (auth/tenant/etc.), and request body shape as sent by the frontend
- Exact fields the frontend actually reads from the response (and any frontend TypeScript types/Zod schemas it assumes)
- Chained dependencies between calls (e.g., an ID returned by call A used as a param in call B)

Do not guess backend behavior—record only what <web-app> sends and expects, and put anything dynamic or unverified under `## Open questions`.
When saving with `workdesk save`, pass `--for "#tool:<tool-id>"` (or `--for "#epic:<epic-id>"`, or omit `--for` with only `<web-app>` in `## Repositories` if standalone) so it files in the right folder.
```

#### Phase 2 — Per-service backend contracts (`/workdesk:doc`)

Run once per downstream service so each repo's doc stays compact, independently refreshable (`/workdesk:doc refresh <id>`), and reusable across tools/epics:

```markdown
/workdesk:doc <service-name> API request/response contracts for endpoints in #doc:<inventory-id>

Inspect <../service-repo> read-only (keep `## Repositories` scoped to `<service-name>` only). Check for OpenAPI/Swagger, GraphQL SDL, Protobuf specs, or Pact/integration test fixtures first, then cross-check them against the actual handlers.

For every endpoint in #doc:<inventory-id> owned by `<service-name>`, trace the full path:
**route/controller → request validator/DTO → service/mapper → response serializer/middleware → DB model** (do not stop at the DB model—capture field renames, casing transforms, omitted fields, and envelope wrappers).

Document:
- In `## How it works` (one `###` subsection per endpoint):
  1. **Request contract:** path/query/header/body fields, exact types, required vs. optional, enum values, validation constraints (min/max, regex, ID format like UUID vs. int).
  2. **Response contract (success + error shapes):** exact JSON shape after serialization, nullable vs. omitted fields, date/currency/enum formats, and status codes the frontend handles.
  3. **Sizes & cardinality:** pagination style (cursor/offset, default & max `limit`), typical and max array lengths, nested object depth, bulk list vs. single record.
- In `## Key files and symbols`: exact `path:line` for every route, validator/DTO, mapper, and serializer.
- In `## Constraints and gotchas`: cross-endpoint entity/FK invariants for DB seeding (e.g., `order.userId` must exist in `/users`, status transitions, totals matching line items) and any discrepancies where `<web-app>`'s assumed types differ from what `<service-name>` actually returns.
- In `## Open questions`: fields sourced dynamically (external APIs, feature flags, runtime computation) that could not be statically verified—mark them `UNKNOWN` with the file/line where the trail ends instead of guessing.

Ownership when saving with `workdesk save`:
- If `<service-name>` is shared across multiple tools/epics, set `## Epic or tool` to `None.` and save with `--for none` (only `<service-name>` in `## Repositories`) so it files under `Projects/<service-name>/Codebase docs/` and any tool or epic can cite `#doc:<id>`.
- If this doc is strictly a tool-specific slice, link `## Epic or tool` to `#tool:<tool-id>` and pass `--for "#tool:<tool-id>"` on `workdesk save`.
```

#### Phase 3 — Plan & build seed DB & mocks in a fresh session (`/workdesk:plan`)

After `/clear` or in a fresh session, feed the saved `#doc:` references straight into `/workdesk:plan` (and then `/workdesk:build`):

```markdown
/workdesk:plan Build seed database and API mocks for <web-app> using #doc:<inventory-id> #doc:<service-a-id> #doc:<service-b-id>

Use the linked `#doc:` contracts as the source of truth (do not re-explore backend repos unless a doc marks a needed field `UNKNOWN`). Design a relational/JSON seed dataset and mock handlers inside <web-app> that satisfy every endpoint contract and cross-endpoint foreign-key invariant. Include:
- A minimal "happy path" seed set (small, fast, deterministic IDs)
- Edge-case records covering nullable fields, empty lists, pagination (2+ pages), long strings, and error states the UI handles
- Realistic array sizes matching the cardinality notes in the contracts
```

### Repo-Files Workflow (Without Workdesk)

Use this workflow when you want plain Markdown files directly in the web app repo (e.g. `seed/contracts/` or a local-only `.contracts/` directory added to `.git/info/exclude`).

#### Phase 1 — Inventory what the web app actually calls

Start in the web app repo so you only trace the slice of each backend you need:

```markdown
Trace all outbound API calls made by this web application (fetch, axios, SDK clients, GraphQL queries/mutations, server actions, BFF routes).

Produce `api-inventory.md` grouped by downstream service/base URL. For each call include:
- HTTP method + path (or GraphQL operation name)
- Where it's called (`file:line`)
- Query params, path params, request headers (auth/tenant/etc.), and request body shape as sent by the frontend
- What fields the frontend actually reads from the response (and any frontend TypeScript types/Zod schemas it assumes)
- Any chained dependencies between calls (e.g., an ID returned by call A used as a param in call B)

Do not guess backend behavior yet—only record what the web app sends and expects.
```

#### Phase 2 — Fan out across backend repos to map exact shapes, sizes, and relationships

Once `api-inventory.md` looks right, spawn one read-only subagent per downstream repo so each repo's exploration stays out of your main context window. Update the repository list below to match your services:

```markdown
Using `api-inventory.md`, inspect the downstream repositories at:
- Service A: `../service-a`
- Service B: `../service-b`

Use a separate read-only subagent per repository. If a repository publishes OpenAPI/Swagger, GraphQL SDL, or Protobuf specs—or has Pact/integration test fixtures—check those first and cross-check them against the handlers.

For every endpoint in `api-inventory.md` owned by that repo, trace the full path:
**route/controller → request validator/DTO → service/mapper → response serializer/middleware → DB model** (do not stop at the DB model—capture any field renames, casing transforms, omitted fields, or envelope wrappers).

Write one contract file per service (`contracts/<service>.md` or `.json`) containing for each endpoint:
1. **Request contract:** path/query/header/body fields, exact types, required vs. optional, enum values, validation constraints (min/max, regex, ID format like UUID vs. int).
2. **Response contract (success + error shapes):** exact JSON shape after serialization, nullable vs. omitted fields, date/currency/enum formats, and status codes the frontend handles.
3. **Sizes & cardinality:** pagination style (cursor/offset, default & max `limit`), typical and max array lengths, nested object depth, and whether the endpoint returns bulk lists vs. single records.
4. **Cross-endpoint entity links (for seeding):** primary/foreign keys and invariants that must hold across endpoints (e.g., `order.userId` must exist in `/users`, `status` transitions, totals that must match line items).
5. **Discrepancies & unknowns:** anywhere the frontend's assumed types differ from what the backend actually returns, plus any fields sourced dynamically (external APIs, feature flags, runtime computation) that couldn't be statically verified.
6. **Citations:** exact `repo/path:line` for every handler and DTO.

Do not invent shapes you cannot verify in code—mark them `UNKNOWN` with the file/line where the trail ends.
```

#### Phase 3 — Generate the seed DB & mocks in a fresh session

Once `contracts/*.md` are written, `/clear` or start a fresh session and point Claude **only** at `api-inventory.md` and `contracts/*`:

```markdown
Read `api-inventory.md` and `contracts/*.md`. Design a relational/JSON seed dataset and mock handlers that satisfy every endpoint contract and cross-endpoint foreign-key invariant. Include:
- A minimal "happy path" seed set (small, fast, deterministic IDs)
- Edge-case records covering nullable fields, empty lists, pagination (2+ pages), long strings, and error states the UI handles
- Realistic array sizes matching the cardinality notes in the contracts
```

## Why These Clauses Matter

- **Caller-first inventory (`#doc:<inventory-id>` / `api-inventory.md`):** Cuts exploration scope by 70–90% and immediately surfaces frontend/backend type drift.
- **"Trace to the serializer, not the DB model":** Prevents the most common hallucination—Claude reading an ORM entity and missing `@JsonIgnore`, `snake_case` serializers, computed getters, or API gateway wrappers.
- **"Cross-endpoint entity links":** The difference between brittle per-endpoint static mocks and a **seed database** where clicking from a list view into a detail view actually works.
- **"Mark `UNKNOWN` instead of guessing":** Stops Claude from fabricating plausible-looking JSON for dynamic `Record<string, any>` / pass-through proxy responses.
- **One `/workdesk:doc` (or subagent) per backend repo:** Keeps context small and cheap, lets shared backend repos stay repo-scoped (`--for none`) so multiple tools/epics can cite them, and leaves refreshable contract docs (`/workdesk:doc refresh <id>`) with `Verified commit` tracking.
- **Check existing specs & fixtures first:** If downstream repos already publish OpenAPI/Swagger, GraphQL SDL, or Protobuf specs—or have Pact/integration test fixtures—checking them first speeds up Phase 2 while still cross-checking handlers to catch spec drift.
