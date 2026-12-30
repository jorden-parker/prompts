# Prompt: Map Multi-Repo APIs (Caller-First) for Seed DB & Mocks

## Setup & Workflow

The biggest mistake when mapping APIs across multiple repos is telling Claude *"explore repos A, B, and C and document their APIs."* That burns huge context on endpoints your web app never calls, and causes Claude to summarize vaguely instead of capturing exact shapes.

Instead, work **caller-first** across three phases, writing the output to files so you can build the seed DB and mocks in a clean session.

### 1. Give Claude read access to the downstream repos

Launch Claude Code from a parent folder containing all repos, or run from your web app repo with `--add-dir`:

```bash
claude --add-dir ../service-a --add-dir ../service-b
```

Or add repos inside an existing session:

```text
/add-dir ../service-a
/add-dir ../service-b
```

### 2. Run the three phases in order

1. **Phase 1 (web app repo):** Trace every outbound API call and write `api-inventory.md`. Review it before moving on.
2. **Phase 2 (same session, with backend repos attached):** Fan out one read-only subagent per downstream repo to trace each called endpoint from route to serializer and write `contracts/<service>.md`.
3. **Phase 3 (fresh session / after `/clear`):** Point Claude **only** at `api-inventory.md` and `contracts/*.md` to generate the seed dataset and mock handlers.

## Prompts

### Phase 1 — Inventory what the web app actually calls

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

### Phase 2 — Fan out across backend repos to map exact shapes, sizes, and relationships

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

### Phase 3 — Generate the seed DB & mocks in a fresh session

Once `contracts/*.md` are written, `/clear` or start a fresh session and point Claude **only** at `api-inventory.md` and `contracts/*`:

```markdown
Read `api-inventory.md` and `contracts/*.md`. Design a relational/JSON seed dataset and mock handlers that satisfy every endpoint contract and cross-endpoint foreign-key invariant. Include:
- A minimal "happy path" seed set (small, fast, deterministic IDs)
- Edge-case records covering nullable fields, empty lists, pagination (2+ pages), long strings, and error states the UI handles
- Realistic array sizes matching the cardinality notes in the contracts
```

## Why These Clauses Matter

- **Caller-first (`api-inventory.md`):** Cuts exploration scope by 70–90% and immediately surfaces frontend/backend type drift.
- **"Trace to the serializer, not the DB model":** Prevents the most common hallucination—Claude reading an ORM entity and missing `@JsonIgnore`, `snake_case` serializers, computed getters, or API gateway wrappers.
- **"Cross-endpoint entity links":** The difference between brittle per-endpoint static mocks and a **seed database** where clicking from a list view into a detail view actually works.
- **"Mark `UNKNOWN` instead of guessing":** Stops Claude from fabricating plausible-looking JSON for dynamic `Record<string, any>` / pass-through proxy responses.
- **One subagent per repo + file output:** Keeps context small and cheap, and leaves you with reusable contract artifacts you can re-verify later if a backend changes.
- **Check existing specs & fixtures first:** If downstream repos already publish OpenAPI/Swagger, GraphQL SDL, or Protobuf specs—or have Pact/integration test fixtures—checking them first speeds up Phase 2 while still cross-checking handlers to catch spec drift.
