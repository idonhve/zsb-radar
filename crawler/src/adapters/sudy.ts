import * as cheerio from 'cheerio'
import { fetchText } from '../lib/http.js'
import { cleanTitle, collapseText, parseDate } from '../lib/text.js'
import { FILE_EXT_RE, extOf, type Adapter, type AttachmentRef, type ListItem } from './types.js'

/** 珠海科技学院把简章正文直接发在公众号，官网列表里就是一条 mp.weixin 外链 */
const WECHAT_RE = /^https?:\/\/mp\.weixin\.qq\.com\//i

/**
 * 苏迪 CMS（珠海科技学院）。
 * 列表项的标志是 <a> 内部有一个 <p> 标题节点——导航项只有纯文本，
 * 靠这一点可以把侧边栏、页脚链接全部排除。
 * 分页靠 a.pgNext 跟随，不拼页码。
 */
export const sudyAdapter: Adapter = {
  async fetchListPage(_source, url) {
    const $ = cheerio.load(await fetchText(url))

    const items: ListItem[] = []
    const seen = new Set<string>()

    $('li > a[href]').each((_, el) => {
      const $a = $(el)
      const href = $a.attr('href')
      if (!href) return

      const $title = $a.find('p').first()
      if (!$title.length) return

      const title = cleanTitle($title.text() || $a.attr('title') || '')
      if (!title) return

      const abs = new URL(href, url).toString()
      if (seen.has(abs)) return
      seen.add(abs)

      items.push({
        url: abs,
        title,
        publishedAt: parseDate($a.find('span').first().text()),
        external: WECHAT_RE.test(abs),
      })
    })

    const next = $('a.pgNext[href]').first().attr('href')
    return { items, nextUrl: next ? new URL(next, url).toString() : null }
  },

  async fetchDetail(_source, item) {
    if (item.external) {
      return {
        title: item.title,
        bodyText: '',
        publishedAt: item.publishedAt,
        attachments: [],
      }
    }

    const $ = cheerio.load(await fetchText(item.url))
    const bodyEl = $('div.v_news_content, div#vsb_content, div.article-content, article').first()

    const title = cleanTitle($('h1').first().text()) || cleanTitle($('title').text()) || item.title
    const publishedAt = parseDate($('.arti_update, .article-info, .info').first().text()) ?? item.publishedAt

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

    return { title, bodyText: collapseText(bodyEl.text()), publishedAt, attachments }
  },
}
