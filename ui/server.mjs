import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile, spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  formatContextOutput,
  parsePromptMarkdown,
  parseReadmeSummaries,
  summarizeContextMcpTools,
} from './parser.mjs'

const uiDir = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(uiDir, '..')
const indexHtmlPath = path.join(uiDir, 'index.html')

function loadPrompts() {
  let readmeSummaries = {}
  const readmePath = path.join(rootDir, 'README.md')
  if (fs.existsSync(readmePath)) {
    readmeSummaries = parseReadmeSummaries(fs.readFileSync(readmePath, 'utf8'))
  }

  const entries = fs
    .readdirSync(rootDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.md$/i.test(entry.name) && entry.name.toLowerCase() !== 'readme.md')
    .sort((a, b) => a.name.localeCompare(b.name))

  return entries.map((entry) => {
    const fullPath = path.join(rootDir, entry.name)
    const raw = fs.readFileSync(fullPath, 'utf8')
    const stat = fs.statSync(fullPath)
    const parsed = parsePromptMarkdown(entry.name, raw, readmeSummaries[entry.name] ?? '')
    return {
      ...parsed,
      updatedAt: stat.mtime.toISOString(),
    }
  })
}

function openBrowser(url) {
  const platform = process.platform
  const cmd = platform === 'darwin' ? 'open' : platform === 'win32' ? 'cmd' : 'xdg-open'
  const args = platform === 'win32' ? ['/c', 'start', '', url] : [url]
  try {
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true })
    child.unref()
  } catch {
    // Headless environment or missing opener — user can click the printed URL.
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = ''
    req.on('data', (chunk) => {
      raw += chunk
      if (raw.length > 64 * 1024) {
        reject(new Error('Request body too large'))
        req.destroy()
      }
    })
    req.on('end', () => {
      if (!raw.trim()) return resolve({})
      try {
        resolve(JSON.parse(raw))
      } catch {
        reject(new Error('Invalid JSON body'))
      }
    })
    req.on('error', reject)
  })
}

function captureClaudeContext({ scope = 'global', repoPath = '' } = {}) {
  return new Promise((resolve, reject) => {
    let cwd = ''
    let tempDir = null

    try {
      if (scope === 'repo' && repoPath.trim()) {
        const expanded = repoPath.trim().replace(/^~(?=\/|$)/, os.homedir())
        const resolved = path.resolve(expanded)
        if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
          return reject(new Error(`Directory not found: ${resolved}`))
        }
        cwd = resolved
      } else {
        tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prompts-cc-ctx-'))
        cwd = tempDir
      }
    } catch (err) {
      return reject(err)
    }

    const childEnv = { ...process.env }
    delete childEnv.CLAUDECODE

    const startedAt = Date.now()
    execFile(
      'claude',
      ['-p', '/context', '--no-session-persistence'],
      { cwd, env: childEnv, timeout: 30000, maxBuffer: 2 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (tempDir) {
          fs.rmSync(tempDir, { recursive: true, force: true })
        }
        if (err) {
          const detail = stderr?.trim() || err.message
          return reject(new Error(`Failed to run claude -p "/context": ${detail}`))
        }
        const fullOutput = formatContextOutput(stdout)
        if (!fullOutput) {
          return reject(new Error(`claude -p "/context" returned empty output${stderr ? `: ${stderr.trim()}` : ''}`))
        }
        const summary = summarizeContextMcpTools(fullOutput)
        resolve({
          output: summary.output,
          fullOutput,
          mcpSummarized: summary.summarized,
          mcpToolCount: summary.mcpToolCount,
          scope: tempDir ? 'global' : 'repo',
          cwd: tempDir ? '(empty temp directory — global config only)' : cwd,
          durationMs: Date.now() - startedAt,
        })
      }
    )
  })
}

export function startServer({ port = 4321, open = true } = {}) {
  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1')

    if (req.method === 'POST' && reqUrl.pathname === '/api/capture-context') {
      try {
        const body = await readJsonBody(req)
        const result = await captureClaudeContext({
          scope: body.scope === 'repo' ? 'repo' : 'global',
          repoPath: typeof body.repoPath === 'string' ? body.repoPath : '',
        })
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        })
        res.end(JSON.stringify(result))
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }))
      }
      return
    }

    if (req.method === 'GET' && reqUrl.pathname === '/api/prompts') {
      try {
        const prompts = loadPrompts()
        const body = JSON.stringify({
          repoPath: rootDir,
          prompts,
        })
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        })
        res.end(body)
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ error: String(err) }))
      }
      return
    }

    if (req.method === 'GET' && (reqUrl.pathname === '/' || reqUrl.pathname === '/index.html')) {
      const html = fs.readFileSync(indexHtmlPath, 'utf8')
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      })
      res.end(html)
      return
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('Not found')
  })

  const listen = (targetPort) =>
    new Promise((resolve, reject) => {
      server.once('error', (err) => {
        if (err && err.code === 'EADDRINUSE' && targetPort !== 0) {
          resolve(listen(0))
        } else {
          reject(err)
        }
      })
      server.listen(targetPort, '127.0.0.1', () => {
        const address = server.address()
        const actualPort = typeof address === 'object' && address ? address.port : targetPort
        resolve(actualPort)
      })
    })

  return listen(port).then((actualPort) => {
    const url = `http://127.0.0.1:${actualPort}`
    console.log(`Prompts UI running at ${url}`)
    console.log(`Serving *.md prompts from ${rootDir}`)
    console.log('Press Ctrl+C to stop.')
    if (open) openBrowser(url)
    return { server, url, port: actualPort }
  })
}

// Run when invoked directly via `node ui/server.mjs` or `./prompts-ui`.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const noOpen = args.includes('--no-open')
  const portFlagIdx = args.indexOf('--port')
  const port = portFlagIdx !== -1 && args[portFlagIdx + 1] ? Number(args[portFlagIdx + 1]) : 4321
  startServer({ port: Number.isFinite(port) ? port : 4321, open: !noOpen }).catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
