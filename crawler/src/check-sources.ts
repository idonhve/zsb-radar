import { getAdapter } from './adapters/index.js'
import { ENABLED_SOURCES } from './config/sources.js'
import { shouldInclude } from './pipeline/filter.js'

/**
 * 信息源健康检查：只跑列表页 + 过滤，不抓详情。
 * 用来快速确认「站点改版了没有」——某个源突然 0 条，就是选择器失效的信号。
 *   npm run check:sources
 *   npm run check:sources -- gdmu-tzgg   只查一个源，列出全部条目和过滤理由
 */
const only = process.argv[2]
const sources = only ? ENABLED_SOURCES.filter((s) => s.code === only) : ENABLED_SOURCES

if (sources.length === 0) {
  console.error(only ? `未找到启用的信息源: ${only}` : '没有启用的信息源')
  process.exit(1)
}

let broken = 0

for (const source of sources) {
  const adapter = getAdapter(source.template)
  try {
    const page = await adapter.fetchListPage(source, source.listUrl)
    const dated = page.items.filter((i) => i.publishedAt).length
    const passed = page.items.filter((i) => shouldInclude(source, i.title).include)

    const warn = page.items.length === 0 ? '  ⚠ 列表为空，选择器可能失效' : ''
    console.log(
      `\n=== ${source.code}  列表=${page.items.length} 有日期=${dated} 收录=${passed.length}${warn}`,
    )

    const show = only ? page.items : passed
    for (const it of show.slice(0, only ? 40 : 3)) {
      const verdict = only ? (shouldInclude(source, it.title).include ? '✓' : '✗') : ' '
      const tag = it.external ? '[公众号]' : ''
      console.log(`  ${verdict} ${it.publishedAt ?? '无日期'} ${tag} ${it.title.slice(0, 46)}`)
    }

    if (page.items.length === 0) broken++
  } catch (err) {
    broken++
    console.log(`\n=== ${source.code}  请求失败: ${(err as Error).message}`)
  }
}

console.log(broken === 0 ? '\n全部信息源正常。' : `\n${broken} 个信息源异常，需检查。`)
process.exit(broken === 0 ? 0 : 1)
