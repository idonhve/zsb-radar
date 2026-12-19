import * as cheerio from 'cheerio'
import { fetchText } from '../lib/http.js'
import { cleanTitle, collapseText, parseDate } from '../lib/text.js'
import { extOf, type Adapter, type AttachmentRef, type ListItem } from './types.js'

/**
 * 广东省教育考试院（NFCMS）。
 * 特征：列表 ul.list > li > a + span.time；详情页有 meta ArticleTitle / PubDate；
 * 正文在 div.article；附件 a.nfw-cms-attachment 为直链。
 */
export const eeaAdapter: Adapter = {
  async fetchListPage(_source, url) {
    const html = await fetchText(url)
    const $ = cheerio.load(html)

    const items: ListItem[] = []
    const seen = new Set<string>()

    $('ul.list li').each((_, el) => {
      const $li = $(el)
      const $a = $li.find('a[href]').first()
      const href = $a.attr('href')
      if (!href) return

      const abs = new URL(href, url).toString()
      if (seen.has(abs)) return
      seen.add(abs)

      const title = cleanTitle($a.text())
      if (!title) return

      const dateText = $li.find('span.time').text() || $li.text()
      items.push({ url: abs, title, publishedAt: parseDate(dateText) })
    })

    const nextHref = $('a.next').attr('href')
    let nextUrl = nextHref ? new URL(nextHref, url).toString() : null
    if (nextUrl === url) nextUrl = null

    return { items, nextUrl }
  },

  async fetchDetail(_source, item) {
    const html = await fetchText(item.url)
    const $ = cheerio.load(html)

    const title = cleanTitle($('meta[name="ArticleTitle"]').attr('content') ?? '') || item.title
    const publishedAt = parseDate($('meta[name="PubDate"]').attr('content')) ?? item.publishedAt

    const bodyText = collapseText($('div.article').text())

    const attachments: AttachmentRef[] = []
    const seen = new Set<string>()
    $('a.nfw-cms-attachment').each((_, el) => {
      const $a = $(el)
      const href = $a.attr('href')
      if (!href) return
      const abs = new URL(href, item.url).toString()
      if (seen.has(abs)) return
      seen.add(abs)
      const name = ($a.attr('alt') || $a.text()).trim() || abs.split('/').pop() || 'attachment'
      attachments.push({ name, remoteUrl: abs, ext: extOf(abs, name), requiresReferer: false })
    })

    return { title, bodyText, publishedAt, attachments }
  },
}
