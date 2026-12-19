import { SOURCES } from './config/sources.js'
import { crawlSource } from './pipeline/crawl.js'
import { countDocuments, openDb } from './store/db.js'

/**
 * 历史回补：全量翻页，把近几年的公告一次性捞回来。
 * 用法：npm run backfill -- <sourceCode> [maxPages]
 */
async function main() {
  const code = process.argv[2]
  const maxPagesArg = Number(process.argv[3] ?? 'Infinity')
  const maxPages = Number.isFinite(maxPagesArg) ? maxPagesArg : Infinity

  const source = code ? SOURCES.find((s) => s.code === code) : undefined
  if (!source) {
    console.error('用法: npm run backfill -- <sourceCode> [maxPages]')
    console.error('可选 sourceCode:', SOURCES.map((s) => s.code).join(', '))
    process.exit(1)
  }

  const db = openDb()
  console.log(`回补 ${source.name}，最多 ${maxPages === Infinity ? '全部' : maxPages} 页`)

  const stats = await crawlSource(db, source, { maxPages, forceDetail: false })
  console.log(
    `\n页=${stats.pages} 列表=${stats.listed} 过滤=${stats.filteredOut} ` +
      `重复=${stats.duplicates} 新增=${stats.newDocs} 变更=${stats.changed} 失败=${stats.errors}`,
  )
  console.log(`公告总数 ${countDocuments(db)}`)
}

main().catch((err) => {
  console.error('回补失败:', err)
  process.exit(1)
})
