import * as cheerio from 'cheerio'
import { fetchText } from '../lib/http.js'
import { cleanTitle, collapseText, parseDate } from '../lib/text.js'
import { FILE_EXT_RE, extOf, type Adapter, type AttachmentRef, type ListItem } from './types.js'

/**
 * 广州华立学院。
 * 列表：ul.list-news > li，日期在 span.date，详情地址无扩展名
 * （/zsb/ptzsbzs/lnfs1/content_84178）。
 * 详情：页面本身是空的，只跑一段 window.location.href = 公众号地址 做中转，
 * 所以正文抓不到，只能把跳转目标记下来交给前端。
 */
export const hualiAdapter: Adapter = {
  async fetchListPage(_source, url) {
    const $ = cheerio.load(await fetchText(url))

    const items: ListItem[] = []
    const seen = new Set<string>()

    $('ul.list-news li').each((_, el) => {
      const $li = $(el)
      const $a = $li.find('a[href*="content_"]').first()
      const href = $a.attr('href')
      if (!href) return

      const title = cleanTitle($a.text() || $a.attr('title') || '')
      if (!title) return

      const abs = new URL(href, url).toString()
      if (seen.has(abs)) return
      seen.add(abs)

      items.push({
        url: abs,
        title,
        publishedAt: parseDate($li.find('span.date, .date').first().text()),
      })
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
    const html = await fetchText(item.url)
    const $ = cheerio.load(html)

    // 标题、日期优先取 meta，列表页标题常被截断
    const metaTitle = cleanTitle($('meta[name="ArticleTitle"]').attr('content') ?? '')
    const metaDate = parseDate($('meta[name="PubDate"]').attr('content') ?? '')

    const jump = html.match(/window\.location\.href\s*=\s*["']([^"']+)["']/i)
    if (jump && !/hualixy\.edu\.cn/i.test(jump[1])) {
      return {
        title: metaTitle || item.title,
        bodyText: '',
        publishedAt: metaDate ?? item.publishedAt,
        attachments: [],
        externalUrl: jump[1],
      }
    }

    const bodyEl = $('div.article-content, div.content, article').first()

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
      title: metaTitle || cleanTitle($('h1').first().text()) || item.title,
      bodyText: collapseText(bodyEl.text()),
      publishedAt: metaDate ?? item.publishedAt,
      attachments,
    }
  },
}
