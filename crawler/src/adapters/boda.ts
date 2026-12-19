import * as cheerio from 'cheerio'
import { fetchText } from '../lib/http.js'
import { cleanTitle, collapseText, parseDate } from '../lib/text.js'
import { FILE_EXT_RE, extOf, type Adapter, type AttachmentRef, type ListItem } from './types.js'

/**
 * 博达 CMS 详情页 URL 形如 /info/1046/2987.htm。
 * 列表里既有绝对路径也有相对路径（info/1046/2987.htm），两种都要认。
 */
const DETAIL_HREF = /(?:^|\/)info\/\d+\/\d+\.htm/i

/** 各站日期写法不一：timestyle 系列、span.time、以及 <time> 包裹的日/年月分离结构 */
const DATE_SELECTORS =
  'span[class^="timestyle"], span.time, span.date, .timestyle, .arti_update, .news-date'

/**
 * 取列表项的日期文本。
 * 湛江科技学院写成 <time><span>02</span><em>2026/12</em></time>，
 * 直接 text() 会粘成 "022026/12"，必须按子元素拆开再用空格连接。
 */
function dateTextOf($: cheerio.CheerioAPI, row: cheerio.Cheerio<any>): string {
  const timeEl = row.find('time').first()
  if (timeEl.length) {
    const parts = timeEl
      .find('span, em, i, b')
      .map((_, c) => $(c).text().trim())
      .get()
      .filter(Boolean)
    if (parts.length) return parts.join(' ')
    const whole = timeEl.text().trim()
    if (whole) return whole
  }
  const dateEl = row.find(DATE_SELECTORS).first()
  if (dateEl.length) return dateEl.text()

  // 兜底：扫描行内所有内联元素，谁长得像日期就用谁。
  // 新华学院写成 <span class="fr">2026-05-08</span>，class 名毫无规律可言。
  let found = ''
  row.find('span, em, i, font, td').each((_, c) => {
    if (found) return
    const t = $(c).text().trim()
    if (t.length <= 20 && parseDate(t)) found = t
  })
  if (found) return found

  // 最后整行兜底，截断防止把摘要里的年份当发布日期
  return row.is('tr') ? row.text() : row.text().slice(0, 80)
}

/**
 * 博达 CMS（广东医科大学、湛江科技学院、广州新华学院、广州南方学院、
 * 广州华商学院、深圳职业技术大学、肇庆医学院等 7 所院校共用）。
 *
 * 陷阱一：列表是 table 布局，class 带随机后缀（c270435 / timestyle270435），不能写死。
 * 陷阱二：分页编号倒序，1.htm 是末页，无法直接得知总页数。
 *        因此采用「跟随下页链接」迭代，而不是按页码拼接。
 */
export const bodaAdapter: Adapter = {
  async fetchListPage(_source, url) {
    const html = await fetchText(url)
    const $ = cheerio.load(html)

    const items: ListItem[] = []
    const seen = new Set<string>()

    $('a[href]').each((_, el) => {
      const $a = $(el)
      const href = $a.attr('href')
      if (!href || !DETAIL_HREF.test(href)) return

      const abs = new URL(href, url).toString()
      if (seen.has(abs)) return

      const title = cleanTitle($a.attr('title') || $a.text())
      if (!title) return

      // 不在列表项里的 info 链接基本都是栏目标签（「招生章程」「自主招生」这类）
      const row = $a.closest('li, tr, div.news-item').first()
      if (!row.length) return

      const publishedAt = parseDate(dateTextOf($, row))
      // 无日期的短标题几乎都是导航，真实公告至少带一个日期
      if (!publishedAt && title.length < 8) return

      seen.add(abs)
      items.push({ url: abs, title, publishedAt })
    })

    let nextUrl: string | null = null
    $('a[href]').each((_, el) => {
      if (nextUrl) return
      const $a = $(el)
      const text = $a.text().trim()
      if (/^(下页|下一页|下一页>|下页>|>)$/.test(text)) {
        const href = $a.attr('href')
        if (href) nextUrl = new URL(href, url).toString()
      }
    })
    if (nextUrl === url) nextUrl = null

    return { items, nextUrl }
  },

  async fetchDetail(_source, item) {
    const html = await fetchText(item.url)
    const $ = cheerio.load(html)

    const bodyEl = $('div#vsb_content, div.v_news_content, div#vsb_newscontent').first()
    const bodyText = collapseText(bodyEl.text())

    const title =
      cleanTitle(bodyEl.closest('form').find('h1, .arti_title').first().text()) ||
      cleanTitle($('title').text().replace(/-.*$/, '')) ||
      item.title

    const dateText = bodyEl.closest('form').find('.arti_update, .arti_metas').text()
    const publishedAt = parseDate(dateText) ?? item.publishedAt

    const attachments: AttachmentRef[] = []
    const seen = new Set<string>()
    $('a[href]').each((_, el) => {
      const $a = $(el)
      const href = $a.attr('href')
      if (!href) return

      const isDownload = /download\.jsp/i.test(href)
      const isFile = FILE_EXT_RE.test(href.split('?')[0])
      if (!isDownload && !isFile) return

      const abs = new URL(href, item.url).toString()
      if (seen.has(abs)) return
      seen.add(abs)

      const name = ($a.text() || $a.attr('title') || abs.split('/').pop() || 'attachment').trim()
      attachments.push({
        name,
        remoteUrl: abs,
        ext: extOf(abs, name),
        requiresReferer: isDownload,
      })
    })

    return { title, bodyText, publishedAt, attachments }
  },
}
