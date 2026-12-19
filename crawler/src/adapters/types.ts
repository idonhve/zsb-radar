export type TemplateName = 'eea' | 'boda' | 'sudy' | 'gkd' | 'huali' | 'gzhs' | 'custom'

export interface SourceConfig {
  /** 唯一标识，同时用作数据库主键 */
  code: string
  /** 展示名 */
  name: string
  /** 机构名，用于前端按院校分组 */
  org: string
  /** province = 省考试院，college = 招生院校 */
  orgType: 'province' | 'college'
  /** 办学性质：公办 / 民办。省考试院不是学校，留空 */
  ownership?: 'public' | 'private'
  /** 列表页入口 */
  listUrl: string
  template: TemplateName
  /** 命中任一关键词才收录；为空表示不过滤 */
  keywordInclude: string[]
  /** 命中任一关键词直接丢弃，优先级高于 include */
  keywordExclude: string[]
  /** 轮询间隔（分钟） */
  intervalMin: number
  /** 已入库公告重抓详情的间隔（天），用于发现改稿 */
  recheckDays: number
  enabled: boolean
}

export interface ListItem {
  url: string
  title: string
  publishedAt: string | null
  /**
   * 正文不在官网，而在微信公众号。
   * 这类条目不去抓详情（抓不到），入库时正文留空、标注来源，
   * 前端展示为「正文在公众号，点击查看」。
   */
  external?: boolean
}

export interface ListPage {
  items: ListItem[]
  /** 下一页地址，null 表示已到末页 */
  nextUrl: string | null
}

export interface AttachmentRef {
  name: string
  remoteUrl: string
  ext: string
  /** 博达 download.jsp 这类非直链需要带 Referer 才不返回错误页 */
  requiresReferer: boolean
}

export interface Detail {
  title: string
  bodyText: string
  publishedAt: string | null
  attachments: AttachmentRef[]
  /**
   * 正文在站外。华立学院的做法是详情页只放一行
   * window.location.href = "https://mp.weixin.qq.com/..." 做中转，
   * 这种页面抓不到正文，只能把真实地址记下来。
   */
  externalUrl?: string
}

export interface Adapter {
  fetchListPage(source: SourceConfig, url: string): Promise<ListPage>
  fetchDetail(source: SourceConfig, item: ListItem): Promise<Detail>
}

export const FILE_EXT_RE = /\.(pdf|docx?|xlsx?|pptx?|zip|rar|7z)$/i

export function extOf(url: string, fallbackName = ''): string {
  const clean = url.split('?')[0].split('#')[0]
  const m = clean.match(FILE_EXT_RE)
  if (m) return m[1].toLowerCase()
  const n = fallbackName.match(FILE_EXT_RE)
  return n ? n[1].toLowerCase() : ''
}
