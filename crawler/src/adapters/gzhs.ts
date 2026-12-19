import * as cheerio from 'cheerio'
import { fetchText } from '../lib/http.js'
import { cleanTitle, collapseText, parseDate } from '../lib/text.js'
import { FILE_EXT_RE, extOf, type Adapter, type AttachmentRef, type ListItem } from './types.js'

const WECHAT_RE = /^https?:\/\/mp\.weixin\.qq\.com\//i

const CN_MONTH: Record<string, number> = {
  一月: 1,
  二月: 2,
  三月: 3,
  四月: 4,
  五月: 5,
  六月: 6,
  七月: 7,
  八月: 8,
  九月: 9,
  十月: 10,
  十一月: 11,
  十二月: 12,
}

/**
 * 广州华商学院。
 * 列表项是 div.news-item，日期写成 <div class="day">29</div> +
 * <div class="month">四月</div>——**没有年份**。
 * 按「列表倒序 + 推断结果晚于今天则属于去年」补年份，
 * 最多跨一年，误差只影响排序不影响抓取。
 */
function inferDate(dayText: string, monthText: string): string | null {
  const day = Number(dayText.trim())
  const month = CN_MONTH[monthText.trim()]
  if (!day || !month) return null

  const now = new Date()
  const today = now.toISOString().slice(0, 10)
  const thisYear = parseDate(`${now.getFullYear()}-${month}-${day}`)
  if (!thisYear) return null

  if (thisYear <= today) return thisYear
  return parseDate(`${now.getFullYear() - 1}-${month}-${day}`)
}

export const gzhsAdapter: Adapter = {
  async fetchListPage(_source, url) {
    const $ = cheerio.load(await fetchText(url))

    const items: ListItem[] = []
    const seen = new Set<string>()

    $('div.news-item').each((_, el) => {
      const $item = $(el)
      const $a = $item.find('a[href]').first()
      const href = $a.attr('href')
      if (!href) return

      const title = cleanTitle($item.find('h3').first().text() || $a.attr('title') || '')
      if (!title) return

      const abs = new URL(href, url).toString()
      if (seen.has(abs)) return
      seen.add(abs)

      const publishedAt =
        inferDate(
          $item.find('.news-date .day').first().text(),
          $item.find('.news-date .month').first().text(),
        ) ?? parseDate($item.find('.news-date').first().text())

      items.push({ url: abs, title, publishedAt, external: WECHAT_RE.test(abs) })
    })

    let nextUrl: string | null = null
    $('a[href]').each((_, el) => {
      if (nextUrl) return
      if ($(el).text().trim() === '下一页') {
        const href = $(el).attr('href')
        if (href) nextUrl = new URL(href, url).toString()
      }
    })
    if (nextUrl === url) nextUrl = null

    return { items, nextUrl }
  },

  async fetchDetail(_source, item) {
    if (item.external) {
      return { title: item.title, bodyText: '', publishedAt: item.publishedAt, attachments: [] }
    }

    const $ = cheerio.load(await fetchText(item.url))
    const bodyEl = $('div.article-content, div#vsb_content, div.news-content').first()

    const attachments: AttachmentRef[] = []
    const seen = new Set<string>()
    $('a[href]').each((_, el) => {
      const $a = $(el)
      const href = $a.attr('href')
      if (!href) return
      const isDownload = /download\.jsp/i.test(href)
      if (!isDownload && !FILE_EXT_RE.test(href.split('?')[0])) return

      const abs = new URL(href, item.url).toString()
      if (seen.has(abs)) return
      seen.add(abs)

      const name = ($a.text() || abs.split('/').pop() || 'attachment').trim()
      attachments.push({ name, remoteUrl: abs, ext: extOf(abs, name), requiresReferer: isDownload })
    })

    return {
      title: cleanTitle($('h1, h3').first().text()) || item.title,
      bodyText: collapseText(bodyEl.text()),
      publishedAt: item.publishedAt,
      attachments,
    }
  },
}
