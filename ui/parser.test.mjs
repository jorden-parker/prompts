import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  formatContextOutput,
  parsePromptMarkdown,
  parseReadmeSummaries,
  summarizeContextMcpTools,
} from './parser.mjs'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

test('parses claude-code-context-audit.md into prompt block + surrounding details + placeholder', () => {
  const readme = fs.readFileSync(path.join(rootDir, 'README.md'), 'utf8')
  const summaries = parseReadmeSummaries(readme)
  const raw = fs.readFileSync(path.join(rootDir, 'claude-code-context-audit.md'), 'utf8')
  const parsed = parsePromptMarkdown(
    'claude-code-context-audit.md',
    raw,
    summaries['claude-code-context-audit.md']
  )

  assert.equal(parsed.promptSource, 'section-fence')
  assert.match(parsed.title, /Audit Claude Code Configuration/)
  assert.match(parsed.promptText, /^Audit my Claude Code configuration/)
  assert.match(parsed.promptText, /Once I approve specific items/)
  assert.doesNotMatch(parsed.promptText, /Recommended Model & Setup/)
  assert.match(parsed.detailsMarkdown, /Recommended Model & Setup/)
  assert.match(parsed.detailsMarkdown, /Notes & Verification/)
  assert.deepEqual(parsed.placeholders, [
    { token: '<paste /context output here>', label: 'paste /context output here' },
  ])
})

test('parses multi-repo-api-mapping.md as multi-phase ## Prompts section preserving all phases', () => {
  const readme = fs.readFileSync(path.join(rootDir, 'README.md'), 'utf8')
  const summaries = parseReadmeSummaries(readme)
  const raw = fs.readFileSync(path.join(rootDir, 'multi-repo-api-mapping.md'), 'utf8')
  const parsed = parsePromptMarkdown(
    'multi-repo-api-mapping.md',
    raw,
    summaries['multi-repo-api-mapping.md']
  )

  assert.equal(parsed.promptSource, 'section')
  assert.match(parsed.title, /Map Multi-Repo APIs/)
  assert.match(parsed.promptText, /Workdesk Workflow/)
  assert.match(parsed.promptText, /Repo-Files Workflow/)
  assert.match(parsed.promptText, /Phase 1/)
  assert.match(parsed.promptText, /Phase 2/)
  assert.match(parsed.promptText, /Phase 3/)
  assert.match(parsed.promptText, /--for none/)
  assert.doesNotMatch(parsed.promptText, /Why These Clauses Matter/)
  assert.match(parsed.detailsMarkdown, /Recommended Model, Setup & Workflow/)
  assert.match(parsed.detailsMarkdown, /workdesk` Claude Code plugin/)
  assert.match(parsed.detailsMarkdown, /What to expect/)
  assert.match(parsed.detailsMarkdown, /Choose where to store the contract docs/)
  assert.match(parsed.detailsMarkdown, /Why These Clauses Matter/)
  assert.match(parsed.summary, /Caller-first/)
})

test('parses react-api-type-extraction.md as whole-file prompt without leading H1', () => {
  const raw = fs.readFileSync(path.join(rootDir, 'react-api-type-extraction.md'), 'utf8')
  const parsed = parsePromptMarkdown('react-api-type-extraction.md', raw)

  assert.equal(parsed.promptSource, 'whole-file')
  assert.equal(parsed.title, 'Extract API Response Types from a React Repo for Mock Generation')
  assert.match(parsed.promptText, /^You are building the extraction engine/)
  assert.equal(parsed.detailsMarkdown, '')
  assert.ok(parsed.promptHeadings.length > 0)
})

test('formatContextOutput strips ANSI escapes and preamble before ## Context Usage', () => {
  const messy = '\u001b[33mNotice: something\u001b[0m\r\n\r\n## Context Usage\r\n\r\n**Model:** opus\r\n\r\n\r\n| Category | Tokens |\n|---|---|\n| System tools | 10k |\n'
  const clean = formatContextOutput(messy)
  assert.equal(
    clean,
    '## Context Usage\n\n**Model:** opus\n\n| Category | Tokens |\n|---|---|\n| System tools | 10k |'
  )
})

test('summarizeContextMcpTools rolls up large MCP Tools tables by server', () => {
  const rows = [
    ...Array.from({ length: 20 }, (_, i) => `| alpha_tool_${i} | alpha | 100 |`),
    ...Array.from({ length: 10 }, (_, i) => `| beta_tool_${i} | beta | ~50 |`),
  ]
  const md = [
    '## Context Usage',
    '',
    '### MCP Tools',
    '',
    '| Tool | Server | Tokens |',
    '|------|--------|--------|',
    ...rows,
    '',
    '### Skills',
    '',
    '| Skill | Source | Tokens |',
    '|-------|--------|--------|',
    '| foo | Built-in | ~60 |',
  ].join('\n')

  const res = summarizeContextMcpTools(md, 25)
  assert.equal(res.summarized, true)
  assert.equal(res.mcpToolCount, 30)
  assert.match(res.output, /### MCP Tools \(summarized by server — 30 tools, ~2\.5k tokens\)/)
  assert.match(res.output, /\| alpha \| 20 \| ~2\.0k \|/)
  assert.match(res.output, /\| beta \| 10 \| ~500 \|/)
  assert.match(res.output, /### Skills/)
  assert.doesNotMatch(res.output, /alpha_tool_0/)
})
