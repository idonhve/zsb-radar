import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { ENABLED_SOURCES } from './config/sources.js'
import { ownershipOf } from './config/schools.js'
import { openDb, syncSourceOwnership } from './store/db.js'

/**
 * 把数据库导出成静态 JSON，供前端直接读取。
 * 这样前端不需要任何后端或数据库服务，纯静态托管即可，
 * 也避开了「GitHub Actions 里 SQLite 无法持久化」的问题。
 *
 * 输出：
 *   web/public/data/index.json     列表（无正文，带摘要）
 *   web/public/data/docs/{id}.json 单条详情（完整正文 + 附件 + 变更记录）
 */
const WEB_ROOT = resolve(process.cwd(), '..', 'web', 'public')
const OUT_ROOT = resolve(WEB_ROOT, 'data')
const DATA_DIR = resolve(OUT_ROOT, 'docs')

const SUMMARY_LEN = 180

const db = openDb()

// 导出前先按院校名单校正一遍标签，避免名单改过、但还没抓取时数据不一致
for (const s of ENABLED_SOURCES) {
  syncSourceOwnership(db, s.code, ownershipOf(s.org))
}

interface DocRow {
  id: number
  source_code: string
  title: string
  url: string
  published_at: string | null
  body_text: string | null
  is_nursing: number
  body_source: string
  external_url: string | null
  all_urls: string
  ownership: string | null
}

const docs = db
  .prepare(
    `SELECT id, source_code, title, url, published_at, body_text, is_nursing,
            body_source, external_url, all_urls, ownership
     FROM documents
     ORDER BY published_at DESC, id DESC`,
  )
  .all() as unknown as DocRow[]

const orgOf = new Map(
  ENABLED_SOURCES.map((s) => [s.code, { org: s.org, name: s.name, orgType: s.orgType }]),
)

const attStmt = db.prepare(
  `SELECT name, ext, remote_url, size_bytes, download_status, sha256
   FROM attachments WHERE document_id = ? ORDER BY id`,
)
const verStmt = db.prepare(
  `SELECT captured_at, change_type FROM document_versions
   WHERE document_id = ? ORDER BY captured_at DESC`,
)

rmSync(DATA_DIR, { recursive: true, force: true })
mkdirSync(DATA_DIR, { recursive: true })

const index = docs.map((d) => {
  const org = orgOf.get(d.source_code)
  const attachments = attStmt.all(d.id) as {
    name: string
    ext: string | null
    remote_url: string
    size_bytes: number | null
    download_status: string
    sha256: string | null
  }[]
  const versions = verStmt.all(d.id) as { captured_at: string; change_type: string }[]

  const body = d.body_text ?? ''
  const summary = body.replace(/\s+/g, ' ').slice(0, SUMMARY_LEN)

  // 详情文件：列表页用不到的大字段全部放这里
  writeFileSync(
    resolve(DATA_DIR, `${d.id}.json`),
    JSON.stringify({
      id: d.id,
      title: d.title,
      url: d.url,
      publishedAt: d.published_at,
      bodyText: body,
      bodySource: d.body_source,
      externalUrl: d.external_url,
      sourceCode: d.source_code,
      org: org?.org ?? d.source_code,
      sourceName: org?.name ?? d.source_code,
      ownership: d.ownership ?? ownershipOf(org?.org ?? ''),
      isNursing: d.is_nursing === 1,
      attachments: attachments.map((a) => ({
        name: a.name,
        ext: a.ext,
        remoteUrl: a.remote_url,
        sizeBytes: a.size_bytes,
        status: a.download_status,
        sha256: a.sha256,
      })),
      versions: versions.map((v) => ({ capturedAt: v.captured_at, changeType: v.change_type })),
    }),
  )

  return {
    id: d.id,
    title: d.title,
    url: d.external_url ?? d.url,
    publishedAt: d.published_at,
    summary,
    sourceCode: d.source_code,
    org: org?.org ?? d.source_code,
    orgType: org?.orgType ?? 'college',
    ownership: d.ownership ?? ownershipOf(org?.org ?? ''),
    isNursing: d.is_nursing === 1,
    bodySource: d.body_source,
    bodyLength: body.length,
    attachments: attachments.map((a) => ({
      name: a.name,
      ext: a.ext,
      status: a.download_status,
      sizeBytes: a.size_bytes,
    })),
    changeCount: versions.length,
    duplicateUrls: JSON.parse(d.all_urls).length,
  }
})

writeFileSync(
  resolve(OUT_ROOT, 'index.json'),
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      total: index.length,
      sources: ENABLED_SOURCES.map((s) => {
        const row = db.prepare('SELECT last_ok_at, last_error FROM sources WHERE code = ?').get(s.code) as
          | { last_ok_at: string | null; last_error: string | null }
          | undefined
        return {
          code: s.code,
          name: s.name,
          org: s.org,
          orgType: s.orgType,
          ownership: ownershipOf(s.org),
          listUrl: s.listUrl,
          lastOkAt: row?.last_ok_at ?? null,
          lastError: row?.last_error ?? null,
        }
      }),
      documents: index,
    },
    null,
    0,
  ),
)

/**
 * 给页面里的 css/js 带上内容哈希。
 * GitHub Pages 对静态资源缓存 10 分钟，不带版本号时会出现
 * 「HTML 已经是新的、脚本还是旧的」，筛选之类的交互就会失灵。
 */
function stampAssets(): string {
  const assets = ['style.css', 'app.js', 'admin/admin.css', 'admin/admin.js']
  const hash = createHash('sha256')
  for (const file of assets) hash.update(readFileSync(resolve(WEB_ROOT, file)))
  const version = hash.digest('hex').slice(0, 8)

  for (const page of ['index.html', 'admin/index.html']) {
    const path = resolve(WEB_ROOT, page)
    const html = readFileSync(path, 'utf8')
    const next = html.replace(
      /(href|src)="([^"]+\.(?:css|js))(?:\?v=[^"]*)?"/g,
      (_m, attr, url) => `${attr}="${url}?v=${version}"`,
    )
    if (next !== html) writeFileSync(path, next)
  }
  return version
}

const assetVersion = stampAssets()

console.log(`已导出 ${index.length} 条公告到 ${OUT_ROOT}`)
console.log(`  列表 index.json`)
console.log(`  详情 docs/*.json 共 ${index.length} 个文件`)
console.log(`  静态资源版本 ${assetVersion}`)
