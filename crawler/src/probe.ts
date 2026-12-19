import * as cheerio from 'cheerio'
import { fetchRaw } from './lib/http.js'

/**
 * 通用页面结构诊断工具。
 * 用法：npm run probe -- <url>
 * 用途：为适配器确定选择器，不必每次手动翻 HTML。
 */
async function main() {
  const url = process.argv[2]
  if (!url) {
    console.error('用法: npm run probe -- <url>')
    process.exit(1)
  }

  const { buffer, contentType, finalUrl } = await fetchRaw(url)
  const html = new TextDecoder('utf-8').decode(buffer)
  const $ = cheerio.load(html)

  console.log(`\n=== ${finalUrl}`)
  console.log(`bytes=${buffer.length} content-type=${contentType}`)

  const metas = ['ArticleTitle', 'PubDate', 'ColumnName', 'ColumnType']
  for (const name of metas) {
    const v = $(`meta[name="${name}"]`).attr('content')
    if (v) console.log(`meta[${name}] = ${v}`)
  }

  console.log('\n--- 列表容器（li 数量 >= 5）')
  $('ul, ol, div').each((_, el) => {
    const $el = $(el)
    const lis = $el.children('li')
    if (lis.length < 5) return
    const cls = $el.attr('class') ?? $el.attr('id') ?? '(无)'
    const sample = lis
      .first()
      .html()
      ?.replace(/\s+/g, ' ')
      .slice(0, 320)
    console.log(`[${el.tagName}.${cls}] li=${lis.length}`)
    console.log(`  样本: ${sample}`)
  })

  console.log('\n--- 正文候选（按文本量排序前 5）')
  const candidates: { sel: string; len: number }[] = []
  $('div, article, section, td').each((_, el) => {
    const $el = $(el)
    const text = $el.text().replace(/\s+/g, '')
    if (text.length < 120) return
    const id = $el.attr('id')
    const cls = $el.attr('class')
    const sel = `${el.tagName.toLowerCase()}${id ? '#' + id : ''}${cls ? '.' + cls.split(/\s+/).join('.') : ''}`
    candidates.push({ sel, len: text.length })
  })
  candidates
    .sort((a, b) => b.len - a.len)
    .slice(0, 5)
    .forEach((c) => console.log(`[${c.sel}] textLen=${c.len}`))

  console.log('\n--- 分页链接')
  $('a').each((_, el) => {
    const $a = $(el)
    const cls = $a.attr('class') ?? ''
    const text = $a.text().trim()
    if (/page|first|last|next|prev|current/i.test(cls) || /^(下一页|上一页|末页|最后一页|尾页)$/.test(text)) {
      console.log(`[${cls}] "${text}" -> ${$a.attr('href')}`)
    }
  })

  console.log('\n--- 附件链接')
  $('a').each((_, el) => {
    const $a = $(el)
    const href = $a.attr('href') ?? ''
    const cls = $a.attr('class') ?? ''
    if (/attachment|download/i.test(cls) || /\.(pdf|docx?|xlsx?|zip|rar)(\?|$)/i.test(href)) {
      console.log(`[${cls}] "${$a.text().trim()}" -> ${href}`)
    }
  })

  console.log('')
}

main().catch((err) => {
  console.error('probe 失败:', err)
  process.exit(1)
})
