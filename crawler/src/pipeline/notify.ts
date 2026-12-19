import type { DatabaseSync } from 'node:sqlite'
import {
  listUnnotifiedDocuments,
  listUnnotifiedVersions,
  markNotified,
  type NotifyDocument,
  type NotifyVersion,
} from '../store/db.js'

export interface NotifyPayload {
  docs: NotifyDocument[]
  versions: NotifyVersion[]
}

export interface MailConfig {
  host: string
  port: number
  user: string
  pass: string
  from: string
  to: string[]
}

const SOURCE_LABEL: Record<string, string> = {}

export function setSourceLabels(map: Record<string, string>): void {
  Object.assign(SOURCE_LABEL, map)
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function excerpt(text: string | null, max = 120): string {
  if (!text) return ''
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max)}…` : flat
}

/** 收集本次要推送的内容。sinceHours 之内入库的才算新，避免首次部署把历史全推一遍 */
export function collectPending(db: DatabaseSync, sinceHours: number): NotifyPayload {
  const since = new Date(Date.now() - sinceHours * 3600_000).toISOString()
  return {
    docs: listUnnotifiedDocuments(db, since),
    versions: listUnnotifiedVersions(db, since),
  }
}

export function buildSubject(payload: NotifyPayload): string {
  const parts: string[] = []
  if (payload.docs.length) parts.push(`${payload.docs.length} 条新公告`)
  if (payload.versions.length) parts.push(`${payload.versions.length} 条变更`)
  return `【护理专升本雷达】${parts.join(' · ')}`
}

export function buildHtml(payload: NotifyPayload): string {
  const now = new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })

  const docBlock = payload.docs
    .map((d) => {
      const badge = d.is_nursing
        ? '<span style="background:#e8f5e9;color:#2e7d32;padding:1px 6px;border-radius:3px;font-size:12px;">护理</span>'
        : ''
      const ext = d.body_source === 'external'
        ? '<span style="background:#fff3e0;color:#e65100;padding:1px 6px;border-radius:3px;font-size:12px;">正文在公众号</span>'
        : ''
      const att = d.att_count > 0 ? `<span style="color:#666;font-size:12px;">附件 ${d.att_count} 个</span>` : ''
      const link = d.external_url ?? d.url

      return `
      <div style="padding:14px 0;border-bottom:1px solid #eee;">
        <div style="font-size:12px;color:#888;margin-bottom:4px;">
          ${esc(SOURCE_LABEL[d.source_code] ?? d.source_code)} · ${esc(d.published_at ?? '无日期')}
        </div>
        <a href="${esc(link)}" style="color:#1a4fd6;font-size:15px;line-height:1.5;text-decoration:none;font-weight:600;">
          ${esc(d.title)}
        </a>
        <div style="margin-top:6px;color:#555;font-size:13px;line-height:1.7;">${esc(excerpt(d.body_text))}</div>
        <div style="margin-top:8px;">${badge} ${ext} ${att}</div>
      </div>`
    })
    .join('')

  const versionBlock = payload.versions
    .map((v) => {
      const label = v.change_type === 'attachment' ? '附件有更新' : v.change_type === 'body' ? '正文被修改' : '正文和附件都变了'
      return `
      <div style="padding:14px 0;border-bottom:1px solid #eee;">
        <div style="font-size:12px;color:#c62828;margin-bottom:4px;">${label} · ${esc(v.captured_at.slice(0, 16).replace('T', ' '))}</div>
        <a href="${esc(v.url)}" style="color:#1a4fd6;font-size:15px;line-height:1.5;text-decoration:none;font-weight:600;">
          ${esc(v.title)}
        </a>
        <div style="margin-top:6px;color:#555;font-size:13px;line-height:1.7;">${esc(excerpt(v.body_text))}</div>
      </div>`
    })
    .join('')

  return `<!DOCTYPE html>
<html><body style="margin:0;padding:0;background:#f5f6f8;font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;">
  <div style="max-width:620px;margin:0 auto;background:#fff;padding:28px 24px;">
    <div style="font-size:13px;color:#888;letter-spacing:1px;">广东省护理专升本 · 官方信息雷达</div>
    <div style="font-size:12px;color:#aaa;margin-top:4px;">${now}</div>

    ${docBlock ? `<h2 style="font-size:15px;color:#111;margin:24px 0 4px;padding-bottom:8px;border-bottom:2px solid #1a4fd6;">新增公告</h2>${docBlock}` : ''}
    ${versionBlock ? `<h2 style="font-size:15px;color:#111;margin:24px 0 4px;padding-bottom:8px;border-bottom:2px solid #c62828;">公告变更</h2>${versionBlock}` : ''}

    <div style="margin-top:24px;font-size:12px;color:#999;line-height:1.8;">
      数据全部来自广东省教育考试院与各招生院校官网。<br>
      附件若标注「需官网下载」，是因为该站点开启了图形验证码，无法镜像。
    </div>
  </div>
</body></html>`
}

export function buildText(payload: NotifyPayload): string {
  const lines: string[] = ['广东省护理专升本 · 官方信息雷达', '']
  if (payload.docs.length) {
    lines.push(`【新增公告 ${payload.docs.length} 条】`)
    for (const d of payload.docs) {
      lines.push(`· [${d.published_at ?? '无日期'}] ${d.title}`)
      lines.push(`  ${d.external_url ?? d.url}`)
    }
    lines.push('')
  }
  if (payload.versions.length) {
    lines.push(`【公告变更 ${payload.versions.length} 条】`)
    for (const v of payload.versions) {
      lines.push(`· [${v.change_type}] ${v.title}`)
      lines.push(`  ${v.url}`)
    }
  }
  return lines.join('\n')
}

export function readMailConfig(): MailConfig | null {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_TO, MAIL_FROM } = process.env
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS || !MAIL_TO) return null
  return {
    host: SMTP_HOST,
    port: Number(SMTP_PORT ?? 465),
    user: SMTP_USER,
    pass: SMTP_PASS,
    from: MAIL_FROM ?? SMTP_USER,
    to: MAIL_TO.split(',').map((s) => s.trim()).filter(Boolean),
  }
}

/** 发送成功后写 notify_log，保证同一条只推一次 */
export async function sendMail(
  db: DatabaseSync,
  config: MailConfig,
  payload: NotifyPayload,
): Promise<void> {
  const nodemailer = await import('nodemailer')
  const transport = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    auth: { user: config.user, pass: config.pass },
  })

  await transport.sendMail({
    from: config.from,
    to: config.to.join(','),
    subject: buildSubject(payload),
    html: buildHtml(payload),
    text: buildText(payload),
  })

  for (const d of payload.docs) markNotified(db, d.id, 0, 'email')
  for (const v of payload.versions) markNotified(db, v.document_id, v.id, 'email')
}
