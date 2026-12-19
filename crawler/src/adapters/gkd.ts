import * as cheerio from 'cheerio'
import { fetchText } from '../lib/http.js'
import { cleanTitle, collapseText, parseDate } from '../lib/text.js'
import { FILE_EXT_RE, extOf, type Adapter, type AttachmentRef, type ListItem } from './types.js'

/**
 * 广州科技职业技术大学（/channels/4111.html）。
 * 日期拆成两段：<div class="ty-list-txt-r">05</div> 日 +
 * <div class="ty-list-txt-y">2026-12</div> 年月，必须拼起来才认得出。
 * 分页正序：4111.html → 4111_2.html → …
 */
export const gkdAdapter: Adapter = {
  async fetchListPage(_source, url) {
    const $ = cheerio.load(await fetchText(url))

    const items: ListItem[] = []
    const seen = new Set<string>()

    $('div.ty-list-txt li').each((_, el) => {
      const $li = $(el)
      const $a = $li.find('a[href*="/contents/"]').first()
      const href = $a.attr('href')
      if (!href) return

      const title = cleanTitle($li.find('h4').first().text() || $a.attr('title') || '')
      if (!title) return

      const abs = new URL(href, url).toString()
      if (seen.has(abs)) return
      seen.add(abs)

      const day = $li.find('.ty-list-txt-r').first().text().trim()
      const month = $li.find('.ty-list-txt-y').first().text().trim()
      items.push({ url: abs, title, publishedAt: parseDate(`${day} ${month}`) })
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
    const $ = cheerio.load(await fetchText(item.url))

    const bodyEl = $('div.ty-content, div.article-content, div.content, article').first()
    // <title> 是「广州科技职业技术大学招生网-新闻公告-xxx」这种拼装串，
    // 列表页拿到的标题反而更干净，只在列表标题缺失时才退回 <title>
    const title = cleanTitle($('h1').first().text()) || item.title || cleanTitle($('title').text())
    const publishedAt = parseDate($('.ty-detail-time, .time, .date').first().text()) ?? item.publishedAt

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
      title,
      bodyText: collapseText(bodyEl.length ? bodyEl.text() : $('body').text()),
      publishedAt,
      attachments,
    }
  },
}
