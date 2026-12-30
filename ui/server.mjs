import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parsePromptMarkdown, parseReadmeSummaries } from './parser.mjs'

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

export function startServer({ port = 4321, open = true } = {}) {
  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1')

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
