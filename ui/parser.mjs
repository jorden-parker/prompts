/**
 * Parses a prompt Markdown file into:
 * - title & summary
 * - the exact copyable prompt text (either the fenced block under `## Prompt`
 *   or the whole document body when no dedicated `## Prompt` section exists)
 * - surrounding detail/notes Markdown (model guidance, setup, verification)
 * - detected `<paste ...>` / `{{...}}` placeholders for interactive filling
 * - headings for table-of-contents navigation
 */

/**
 * Extracts `{ filename -> purpose }` from README.md's markdown table.
 * @param {string} readmeContent
 * @returns {Record<string, string>}
 */
export function parseReadmeSummaries(readmeContent) {
  /** @type {Record<string, string>} */
  const map = {}
  for (const line of readmeContent.split(/\r?\n/)) {
    const match = line.match(/^\|\s*\[([^\]]+\.md)\]\([^)]+\)\s*\|\s*(.+?)\s*\|$/)
    if (match) {
      map[match[1].trim()] = match[2].trim()
    }
  }
  return map
}

/**
 * Finds the fence opening marker if a line opens a Markdown fenced code block.
 * @param {string} line
 * @returns {{ char: string, length: number, info: string } | null}
 */
function matchFenceOpen(line) {
  const m = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/)
  if (!m) return null
  const char = m[1][0]
  const info = m[2].trim()
  // Backtick info strings cannot contain backticks per CommonMark.
  if (char === '`' && info.includes('`')) return null
  return { char, length: m[1].length, info }
}

/**
 * Checks whether a line closes an open fence.
 * @param {string} line
 * @param {{ char: string, length: number }} fence
 */
function isFenceClose(line, fence) {
  const re = new RegExp(`^ {0,3}${fence.char}{${fence.length},}[ \\t]*$`)
  return re.test(line)
}

/**
 * Extracts unique placeholders like `<paste /context output here>` or `{{variable}}`.
 * Only inspects lines outside code fences inside the prompt text so example commands aren't treated as placeholders.
 * @param {string} promptText
 * @returns {Array<{ token: string, label: string }>}
 */
export function extractPlaceholders(promptText) {
  const seen = new Set()
  /** @type {Array<{ token: string, label: string }>} */
  const result = []
  let activeFence = null

  for (const line of promptText.split(/\r?\n/)) {
    if (activeFence) {
      if (isFenceClose(line, activeFence)) activeFence = null
      continue
    }
    const open = matchFenceOpen(line)
    if (open) {
      activeFence = open
      continue
    }

    // Match `<paste ...>` or `<your ...>` style placeholders (not HTML tags or inline backtick code).
    const strippedInlineCode = line.replace(/`[^`]*`/g, '')
    for (const m of strippedInlineCode.matchAll(/<((?:paste|insert|your|replace)[^<>]{2,80})>/gi)) {
      const token = m[0]
      if (!seen.has(token)) {
        seen.add(token)
        result.push({ token, label: m[1].trim() })
      }
    }
    for (const m of strippedInlineCode.matchAll(/\{\{([^{}]{2,60})\}\}/g)) {
      const token = m[0]
      if (!seen.has(token)) {
        seen.add(token)
        result.push({ token, label: m[1].trim() })
      }
    }
  }

  return result
}

/**
 * Extracts markdown headings (outside code fences) for navigation.
 * @param {string} markdown
 * @returns {Array<{ level: number, text: string, id: string }>}
 */
export function extractHeadings(markdown) {
  /** @type {Array<{ level: number, text: string, id: string }>} */
  const headings = []
  let activeFence = null
  /** @type {Map<string, number>} */
  const slugCounts = new Map()

  for (const line of markdown.split(/\r?\n/)) {
    if (activeFence) {
      if (isFenceClose(line, activeFence)) activeFence = null
      continue
    }
    const open = matchFenceOpen(line)
    if (open) {
      activeFence = open
      continue
    }
    const m = line.match(/^(#{1,4})\s+(.+?)\s*#*$/)
    if (!m) continue
    const level = m[1].length
    const text = m[2].replace(/`/g, '').trim()
    const base = text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'section'
    const count = slugCounts.get(base) ?? 0
    slugCounts.set(base, count + 1)
    const id = count === 0 ? base : `${base}-${count + 1}`
    headings.push({ level, text, id })
  }

  return headings
}

/**
 * @param {string} filename
 * @param {string} raw
 * @param {string} [readmeSummary]
 */
export function parsePromptMarkdown(filename, raw, readmeSummary = '') {
  const lines = raw.split(/\r?\n/)

  // Extract H1 title (and remember its index so we can strip it cleanly).
  let titleLineIndex = -1
  let title = filename.replace(/\.md$/i, '')
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^#\s+(.+)$/)
    if (m) {
      titleLineIndex = i
      title = m[1].replace(/^Prompt:\s*/i, '').trim()
      break
    }
  }

  // Locate a dedicated `## Prompt` section outside code fences.
  let activeFence = null
  let promptHeadingIndex = -1
  let promptSectionEnd = lines.length

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (activeFence) {
      if (isFenceClose(line, activeFence)) activeFence = null
      continue
    }
    const open = matchFenceOpen(line)
    if (open) {
      activeFence = open
      continue
    }

    if (promptHeadingIndex === -1) {
      if (/^##\s+Prompt\s*$/i.test(line)) {
        promptHeadingIndex = i
      }
    } else if (/^##\s+/.test(line)) {
      promptSectionEnd = i
      break
    }
  }

  let promptText = ''
  let promptSource = 'whole-file'
  let detailsMarkdown = ''

  if (promptHeadingIndex !== -1) {
    const sectionLines = lines.slice(promptHeadingIndex + 1, promptSectionEnd)
    // Look for a fenced code block inside `## Prompt`.
    let fenceOpenIdx = -1
    let fenceCloseIdx = -1
    let fenceSpec = null

    for (let i = 0; i < sectionLines.length; i++) {
      if (!fenceSpec) {
        const open = matchFenceOpen(sectionLines[i])
        if (open) {
          fenceSpec = open
          fenceOpenIdx = i
        }
      } else if (isFenceClose(sectionLines[i], fenceSpec)) {
        fenceCloseIdx = i
        break
      }
    }

    if (fenceOpenIdx !== -1 && fenceCloseIdx !== -1) {
      promptText = sectionLines.slice(fenceOpenIdx + 1, fenceCloseIdx).join('\n').trim()
      promptSource = 'section-fence'
    } else {
      promptText = sectionLines.join('\n').trim()
      promptSource = 'section'
    }

    const beforeLines = lines
      .slice(0, promptHeadingIndex)
      .filter((_, idx) => idx !== titleLineIndex)
    const afterLines = lines.slice(promptSectionEnd)
    detailsMarkdown = [...beforeLines, '', ...afterLines]
      .join('\n')
      .replace(/^\n+|\n+$/g, '')
      .replace(/\n{3,}/g, '\n\n')
  } else {
    // Whole-file prompt: strip the leading `# Prompt: ...` heading line if present.
    const bodyLines = titleLineIndex === 0 ? lines.slice(1) : lines
    promptText = bodyLines.join('\n').trim()
    promptSource = 'whole-file'
    detailsMarkdown = ''
  }

  // Fallback summary from the first non-heading, non-empty line if README didn't list one.
  let summary = readmeSummary.trim()
  if (!summary) {
    for (const line of promptText.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (trimmed && !trimmed.startsWith('#') && !trimmed.startsWith('```')) {
        summary = trimmed.length > 160 ? `${trimmed.slice(0, 157)}...` : trimmed
        break
      }
    }
  }

  const placeholders = extractPlaceholders(promptText)
  const wordCount = promptText ? promptText.split(/\s+/).filter(Boolean).length : 0
  const charCount = promptText.length
  const approxTokens = Math.ceil(charCount / 4)

  return {
    filename,
    slug: filename.replace(/\.md$/i, ''),
    title,
    summary,
    promptSource,
    promptText,
    detailsMarkdown,
    raw,
    placeholders,
    promptHeadings: extractHeadings(promptText),
    detailsHeadings: extractHeadings(detailsMarkdown),
    stats: {
      words: wordCount,
      chars: charCount,
      approxTokens,
      lines: promptText ? promptText.split(/\r?\n/).length : 0,
    },
  }
}
