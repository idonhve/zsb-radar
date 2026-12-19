import { openDb } from './store/db.js'

/**
 * 变更检测自测：把一条公告的正文 hash 篡改为假值、并把重抓时间调到很久以前，
 * 再跑一次 crawl，应当产生一条 document_versions 记录。
 *
 * 用法：npm run test:change
 */
const db = openDb()

const target = db
  .prepare(
    `SELECT id, title FROM documents WHERE body_hash IS NOT NULL ORDER BY published_at DESC LIMIT 1`,
  )
  .get() as { id: number; title: string } | undefined

if (!target) {
  console.error('库里没有公告，先跑 npm run crawl')
  process.exit(1)
}

db.prepare("UPDATE documents SET body_hash = 'tampered', detail_checked_at = '2020-01-01' WHERE id = ?").run(
  target.id,
)
console.log(`已篡改 #${target.id}「${target.title}」的正文 hash，并标记为需重抓`)
console.log('现在执行 npm run crawl，预期出现 变更=1')
