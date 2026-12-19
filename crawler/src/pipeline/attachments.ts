import type { DatabaseSync } from 'node:sqlite'
import { fetchRaw, HttpError } from '../lib/http.js'
import { isRealFile, saveFile, sha256Of } from '../lib/files.js'
import {
  countAttachmentsByStatus,
  listPendingAttachments,
  markAttachmentExternal,
  markAttachmentFailed,
  markAttachmentGone,
  markAttachmentOk,
} from '../store/db.js'

export interface DownloadStats {
  scanned: number
  saved: number
  external: number
  gone: number
  failed: number
  bytes: number
}

/** 单文件上限，防止误抓一个几百 MB 的压缩包把运行时长顶穿 */
const MAX_BYTES = 60 * 1024 * 1024

/**
 * 博达 CMS 的 download.jsp 会先返回一个「请输入验证码」页面，
 * 页面里带 createimage.jsp 的图片。这是站点主动设的反爬，不绕过，
 * 直接标记为 external，前端改为跳官网下载。
 */
function isCaptchaPage(buffer: Buffer): boolean {
  const head = buffer.subarray(0, 4096).toString('utf8')
  return head.includes('createimage.jsp') || head.includes('请输入验证码')
}

export async function downloadPendingAttachments(
  db: DatabaseSync,
  opts: { limit: number; dryRun?: boolean },
): Promise<DownloadStats> {
  const stats: DownloadStats = { scanned: 0, saved: 0, external: 0, gone: 0, failed: 0, bytes: 0 }
  const rows = listPendingAttachments(db, opts.limit)

  for (const att of rows) {
    stats.scanned++
    if (opts.dryRun) {
      console.log(`  · ${att.name.slice(0, 40)} -> ${att.remote_url.slice(0, 80)}`)
      continue
    }

    try {
      const res = await fetchRaw(att.remote_url, {
        referer: att.doc_url,
        accept: '*/*',
        retries: 2,
      })

      if (res.buffer.length > MAX_BYTES) {
        markAttachmentFailed(db, att.id, `文件过大 ${(res.buffer.length / 1048576).toFixed(1)}MB`)
        stats.failed++
        continue
      }

      if (isCaptchaPage(res.buffer)) {
        markAttachmentExternal(db, att.id, '官网要求输入验证码，需前往原页下载')
        stats.external++
        continue
      }

      if (!isRealFile(res.buffer)) {
        const type = res.contentType ?? '未知类型'
        markAttachmentFailed(db, att.id, `返回的不是文件（${type}）`)
        stats.failed++
        continue
      }

      const sha = sha256Of(res.buffer)
      const path = saveFile(res.buffer, sha, att.ext ?? '')
      markAttachmentOk(db, att.id, {
        storagePath: path,
        sizeBytes: res.buffer.length,
        sha256: sha,
      })
      stats.saved++
      stats.bytes += res.buffer.length
    } catch (err) {
      // 404/410 和域名解析失败都说明原件已经不在原站上了，
      // 这类历史公告的附件再重试也没用，单独记为 gone。
      if (err instanceof HttpError && (err.status === 404 || err.status === 410)) {
        markAttachmentGone(db, att.id, `原件已从站点下线（HTTP ${err.status}）`)
        stats.gone++
        continue
      }
      const cause = (err as { cause?: { code?: string; message?: string } }).cause
      const message = [(err as Error).message, cause?.code, cause?.message]
        .filter(Boolean)
        .join(' ')
      if (/ENOTFOUND|getaddrinfo|EAI_AGAIN/i.test(message)) {
        markAttachmentGone(db, att.id, '原站域名已停用')
        stats.gone++
        continue
      }
      markAttachmentFailed(db, att.id, message)
      stats.failed++
    }
  }

  return stats
}

export function attachmentSummary(db: DatabaseSync): string {
  const byStatus = countAttachmentsByStatus(db)
  return Object.entries(byStatus)
    .map(([k, v]) => `${k}=${v}`)
    .join(' ')
}
