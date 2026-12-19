import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, resolve } from 'node:path'

/**
 * 本地预览服务：npm run preview
 * 前端是纯静态页面，但 fetch 读 JSON 不能用 file://，所以需要一个 HTTP 服务。
 */
const ROOT = resolve(process.cwd(), 'web', 'public')
const PORT = Number(process.env.PORT ?? 5173)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
}

createServer(async (req, res) => {
  const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0])
  const rel = normalize(urlPath).replace(/^(\.\.[/\\])+/, '')
  let file = join(ROOT, rel)

  if (!file.startsWith(ROOT)) {
    res.writeHead(403).end('forbidden')
    return
  }
  if (urlPath === '/' || urlPath.endsWith('/')) file = join(file, 'index.html')

  try {
    const body = await readFile(file)
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' })
    res.end(body)
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('404 ' + urlPath)
  }
}).listen(PORT, () => {
  console.log(`预览地址 http://localhost:${PORT}`)
  console.log(`静态根目录 ${ROOT}`)
})
