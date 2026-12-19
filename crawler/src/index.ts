import { ENABLED_SOURCES } from './config/sources.js'
import { crawlSource } from './pipeline/crawl.js'
import { countDocuments, openDb } from './store/db.js'

async function main() {
  const db = openDb()
  const only = process.argv[2]
  const sources = only ? ENABLED_SOURCES.filter((s) => s.code === only) : ENABLED_SOURCES

  if (sources.length === 0) {
    console.error(only ? `未找到启用的信息源: ${only}` : '没有启用的信息源')
    process.exit(1)
  }

  console.log(`开始增量抓取，共 ${sources.length} 个信息源。当前公告数 ${countDocuments(db)}`)

  let totalNew = 0
  let totalChanged = 0
  let totalErrors = 0

  for (const source of sources) {
    console.log(`\n▶ ${source.name}`)
    try {
      const stats = await crawlSource(db, source, { maxPages: 2, forceDetail: false })
      console.log(
        `  页=${stats.pages} 列表=${stats.listed} 过滤=${stats.filteredOut} ` +
          `重复=${stats.duplicates} 新增=${stats.newDocs} 变更=${stats.changed} 失败=${stats.errors}`,
      )
      totalNew += stats.newDocs
      totalChanged += stats.changed
      totalErrors += stats.errors
    } catch (err) {
      totalErrors++
      console.error(`  源级失败: ${(err as Error).message}`)
    }
  }

  console.log(
    `\n完成。新增 ${totalNew} 条，变更 ${totalChanged} 条，失败 ${totalErrors} 处。` +
      `公告总数 ${countDocuments(db)}`,
  )
}

main().catch((err) => {
  console.error('抓取失败:', err)
  process.exit(1)
})
