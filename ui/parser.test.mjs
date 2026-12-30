import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parsePromptMarkdown, parseReadmeSummaries } from './parser.mjs'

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

test('parses react-api-type-extraction.md as whole-file prompt without leading H1', () => {
  const raw = fs.readFileSync(path.join(rootDir, 'react-api-type-extraction.md'), 'utf8')
  const parsed = parsePromptMarkdown('react-api-type-extraction.md', raw)

  assert.equal(parsed.promptSource, 'whole-file')
  assert.equal(parsed.title, 'Extract API Response Types from a React Repo for Mock Generation')
  assert.match(parsed.promptText, /^You are building the extraction engine/)
  assert.equal(parsed.detailsMarkdown, '')
  assert.ok(parsed.promptHeadings.length > 0)
})
