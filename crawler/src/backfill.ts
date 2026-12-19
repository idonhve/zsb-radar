import { ENABLED_SOURCES, SOURCES } from './config/sources.js'
import { crawlSource } from './pipeline/crawl.js'
import { countDocuments, openDb } from './store/db.js'

/**
 * 历史回补：全量翻页，把近几年的公告一次性捞回来。
 *   npm run backfill -- <sourceCode> [maxPages]   单个源
 *   npm run backfill:all -- [maxPages]            全部启用源（CI 首次部署用）
 */
async function main() {
  const args = process.argv.slice(2)
  const all = args[0] === '--all'
  const maxPagesArg = Number(args[all ? 1 : 2] ?? 'Infinity')
  const maxPages = Number.isFinite(maxPagesArg) ? maxPagesArg : Infinity

  const targets = all ? ENABLED_SOURCES : SOURCES.filter((s) => s.code === args[0])
  if (targets.length === 0) {
    console.error('用法: npm run backfill -- <sourceCode> [maxPages]')
    console.error('      npm run backfill:all -- [maxPages]')
    console.error('可选 sourceCode:', SOURCES.map((s) => s.code).join(', '))
    process.exit(1)
  }

  const db = openDb()
  console.log(`回补 ${targets.length} 个源，每个最多 ${maxPages === Infinity ? '全部' : maxPages} 页`)

  let failed = 0
  for (const source of targets) {
    console.log(`\n[${source.code}] ${source.name}`)
    try {
      const stats = await crawlSource(db, source, { maxPages, forceDetail: false })
      console.log(
        `  页=${stats.pages} 列表=${stats.listed} 过滤=${stats.filteredOut} ` +
          `重复=${stats.duplicates} 新增=${stats.newDocs} 变更=${stats.changed} 失败=${stats.errors}`,
      )
    } catch (err) {
      failed++
      console.error(`  失败: ${(err as Error).message}`)
    }
  }

  console.log(`\n公告总数 ${countDocuments(db)}`)
  if (failed > 0) {
    console.error(`${failed} 个源回补失败`)
    process.exit(1)
  }
}

main().catch((err) => {
  console.error('回补失败:', err)
  process.exit(1)
})
