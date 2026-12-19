import type { DatabaseSync } from 'node:sqlite'
import { getAdapter } from '../adapters/index.js'
import type { Detail, ListItem, SourceConfig } from '../adapters/types.js'
import { normalizeBody, normalizeTitle, parseDate, sha256 } from '../lib/text.js'
import { ownershipOf } from '../config/schools.js'
import {
  appendAlternateUrl,
  findByDedupeKey,
  findByUrlHash,
  insertDocument,
  insertVersion,
  markDetailChecked,
  recordSourceRun,
  syncSourceOwnership,
  touchSource,
  updateDocumentContent,
  upsertAttachments,
  type DocumentRow,
} from '../store/db.js'
import { isNursingRelevant, shouldInclude } from './filter.js'

export interface CrawlStats {
  source: string
  pages: number
  listed: number
  filteredOut: number
  duplicates: number
  newDocs: number
  changed: number
  unchanged: number
  errors: number
}

export interface CrawlOptions {
  /** 最多翻多少页。增量模式给 2，回补模式给 Infinity */
  maxPages: number
  /** 是否忽略重抓间隔，强制刷新所有详情页 */
  forceDetail: boolean
}

/** 附件指纹。P0 阶段比对「文件名 + 远程地址」，内容级比对在附件下载实现后升级 */
function attachFingerprint(atts: { name: string; remoteUrl: string }[]): string | null {
  if (atts.length === 0) return null
  return sha256(
    atts
      .map((a) => `${a.name}:${a.remoteUrl}`)
      .sort()
      .join('|'),
  )
}

/**
 * 取详情。正文在公众号的条目不去请求详情页——
 * 官网要么直接外链 mp.weixin，要么详情页只放一句 JS 跳转，
 * 两种都抓不到正文，请求了也是白跑。
 */
async function loadDetail(
  adapter: ReturnType<typeof getAdapter>,
  source: SourceConfig,
  item: ListItem,
): Promise<Detail> {
  if (item.external) {
    return {
      title: item.title,
      bodyText: '',
      publishedAt: item.publishedAt,
      attachments: [],
      externalUrl: item.url,
    }
  }
  return adapter.fetchDetail(source, item)
}

function needsRecheck(doc: DocumentRow, recheckDays: number): boolean {
  if (!doc.detail_checked_at) return true
  const elapsed = Date.now() - new Date(doc.detail_checked_at).getTime()
  return elapsed > recheckDays * 86_400_000
}

export async function crawlSource(
  db: DatabaseSync,
  source: SourceConfig,
  opts: CrawlOptions,
): Promise<CrawlStats> {
  const adapter = getAdapter(source.template)
  const stats: CrawlStats = {
    source: source.code,
    pages: 0,
    listed: 0,
    filteredOut: 0,
    duplicates: 0,
    newDocs: 0,
    changed: 0,
    unchanged: 0,
    errors: 0,
  }

  touchSource(db, source.code, source.name, source.org, source.orgType, source.listUrl)

  // 办学性质只看院校名单：名单改了，这个源的历史公告也会在本次抓取里跟着更新
  const ownership = ownershipOf(source.org)
  if (source.orgType === 'college' && !ownership) {
    console.warn(`  ! ${source.org} 还没登记到 config/schools.ts，公告会没有公办/民办标签`)
  }
  syncSourceOwnership(db, source.code, ownership)

  let url: string | null = source.listUrl
  let page = 0

  while (url && page < opts.maxPages) {
    page++
    stats.pages++

    let listPage
    try {
      listPage = await adapter.fetchListPage(source, url)
    } catch (err) {
      // 翻到后面某一页挂了（站点删了旧栏目、分页链接失效），不该让整个源报错，
      // 前面几页已经入库的照常保留。第一页就挂才是源真的不可用。
      if (page === 1) throw err
      console.warn(`  ! 第 ${page} 页取不到，停止翻页：${(err as Error).message}`)
      break
    }

    for (const item of listPage.items) {
      stats.listed++

      const verdict = shouldInclude(source, item.title)
      if (!verdict.include) {
        stats.filteredOut++
        continue
      }

      try {
        const urlHash = sha256(item.url)
        const existing = findByUrlHash(db, urlHash)

        if (existing) {
          if (!opts.forceDetail && !needsRecheck(existing, source.recheckDays)) {
            stats.unchanged++
            continue
          }

          const detail = await loadDetail(adapter, source, item)
          const bodyText = normalizeBody(detail.bodyText)
          const bodyHash = sha256(bodyText)
          const attachHash = attachFingerprint(detail.attachments)

          const bodyChanged = bodyHash !== existing.body_hash
          const attachChanged = attachHash !== existing.attach_hash

          if (bodyChanged || attachChanged) {
            insertVersion(db, {
              documentId: existing.id,
              bodyHash,
              bodyText,
              attachHash,
              changeType: bodyChanged && attachChanged ? 'both' : bodyChanged ? 'body' : 'attachment',
            })
            updateDocumentContent(db, existing.id, {
              bodyText,
              bodyHash,
              attachHash,
              isNursing: isNursingRelevant(source, existing.title, bodyText),
            })
            upsertAttachments(db, existing.id, detail.attachments)
            stats.changed++
          } else {
            markDetailChecked(db, existing.id)
            stats.unchanged++
          }
          continue
        }

        // 跨栏目重复：省考试院同一篇通知在 3 个栏目有 3 个 URL
        const titleKey = normalizeTitle(item.title)
        const publishedAt = parseDate(item.publishedAt)
        const dedupeKey = publishedAt ? sha256(`${titleKey}|${publishedAt}`) : null

        if (dedupeKey) {
          const dup = findByDedupeKey(db, dedupeKey)
          if (dup) {
            appendAlternateUrl(db, dup.id, item.url)
            stats.duplicates++
            continue
          }
        }

        const detail = await loadDetail(adapter, source, item)
        const bodyText = normalizeBody(detail.bodyText)

        insertDocument(db, {
          sourceCode: source.code,
          url: item.url,
          urlHash,
          title: detail.title || item.title,
          titleKey,
          publishedAt: parseDate(detail.publishedAt) ?? publishedAt,
          bodyText,
          bodyHash: sha256(bodyText),
          attachHash: attachFingerprint(detail.attachments),
          dedupeKey,
          isNursing: isNursingRelevant(source, detail.title || item.title, bodyText),
          bodySource: detail.externalUrl ? 'external' : 'html',
          externalUrl: detail.externalUrl ?? null,
          ownership,
        })

        const inserted = findByUrlHash(db, urlHash)
        if (inserted) upsertAttachments(db, inserted.id, detail.attachments)

        stats.newDocs++
      } catch (err) {
        stats.errors++
        console.warn(`  ! 处理失败 ${item.url}: ${(err as Error).message}`)
      }
    }

    url = listPage.nextUrl
  }

  recordSourceRun(db, source.code, stats.errors > 0 ? `${stats.errors} 条处理失败` : null)
  return stats
}
