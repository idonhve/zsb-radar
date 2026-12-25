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
  fromName: string
  to: string[]
  /** 看板里的推送开关；关掉时只允许发测试邮件 */
  enabled: boolean
  /** 看板里点了「发送测试邮件」，本次先发一封测试信 */
  testRequested: boolean
  /** 有值时，发送结果会回报给看板 */
  workerUrl?: string
  feedKey?: string
}

const SOURCE_LABEL: Record<string, string> = {}

const SITE_URL = (process.env.ZSB_SITE_URL || 'https://idonhve.github.io/zsb-radar/').replace(
  /\/?$/,
  '/',
)

const DEFAULT_WORKER = 'https://zsb-radar-log.idonhve.workers.dev'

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

function schoolOf(row: { source_code: string }): string {
  return SOURCE_LABEL[row.source_code] ?? row.source_code
}

/** 更新日期：优先取官网发布日期，没有就用入库日期 */
function dayOf(row: { published_at?: string | null; fetched_at?: string }): string {
  return (row.published_at || row.fetched_at || '').slice(0, 10)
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
  const { added, changed } = toLines(payload)
  const parts: string[] = []
  if (added.length) parts.push(`新增 ${added.length} 条公告`)
  if (changed.length) parts.push(`${changed.length} 条更新`)
  return `【护理专升本雷达】${parts.join(' · ')}`
}

interface MailLine {
  school: string
  day: string
  url: string
  note?: string
}

/** 学校 + 日期就够了；同一所学校同一天的多条公告合并成一行 */
function toLines(payload: NotifyPayload): { added: MailLine[]; changed: MailLine[] } {
  const dedupe = (rows: MailLine[]): MailLine[] => {
    const seen = new Set<string>()
    const out: MailLine[] = []
    for (const row of rows) {
      const key = `${row.school}|${row.day}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push(row)
    }
    return out
  }

  return {
    added: dedupe(
      payload.docs.map((d) => ({
        school: schoolOf(d),
        day: dayOf(d),
        url: d.external_url ?? d.url,
      })),
    ),
    changed: dedupe(
      payload.versions.map((v) => ({
        school: schoolOf(v),
        day: dayOf({ published_at: null, fetched_at: v.captured_at }),
        url: v.url,
        note: '有更新',
      })),
    ),
  }
}

export function buildHtml(payload: NotifyPayload): string {
  const { added, changed } = toLines(payload)

  const table = (rows: MailLine[]) =>
    `<table style="width:100%;border-collapse:collapse;margin:4px 0 18px;">${rows
      .map(
        (row) => `
      <tr>
        <td style="padding:9px 0;border-bottom:1px solid #eee;font-size:14px;">
          <a href="${esc(row.url)}" style="color:#1a4fd6;text-decoration:none;">${esc(row.school)}</a>
        </td>
        <td style="padding:9px 0;border-bottom:1px solid #eee;font-size:13px;color:#666;text-align:right;white-space:nowrap;">
          ${esc(row.day)}${row.note ? `<span style="color:#c62828;"> · ${esc(row.note)}</span>` : ''}
        </td>
      </tr>`,
      )
      .join('')}</table>`

  return `<!DOCTYPE html>
<html><body style="margin:0;padding:0;background:#f5f6f8;font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;">
  <div style="max-width:560px;margin:0 auto;background:#fff;padding:26px 24px;">
    <div style="font-size:13px;color:#888;letter-spacing:1px;">广东省护理专升本 · 官方信息雷达</div>
    ${added.length ? `<div style="font-size:13px;color:#1a4fd6;font-weight:600;margin:22px 0 2px;">新增公告</div>${table(added)}` : ''}
    ${changed.length ? `<div style="font-size:13px;color:#c62828;font-weight:600;margin:22px 0 2px;">公告有更新</div>${table(changed)}` : ''}
    <div style="margin-top:26px;font-size:13px;">
      <a href="${esc(SITE_URL)}" style="color:#1a4fd6;">打开雷达查看 →</a>
    </div>
    <div style="margin-top:18px;font-size:11px;color:#aaa;line-height:1.7;">
      点学校名可以直接打开官网原文。
    </div>
  </div>
</body></html>`
}

export function buildText(payload: NotifyPayload): string {
  const { added, changed } = toLines(payload)
  const lines: string[] = []

  if (added.length) {
    lines.push('新增公告')
    for (const row of added) lines.push(`· ${row.school} · ${row.day}`)
    lines.push('')
  }
  if (changed.length) {
    lines.push('公告有更新')
    for (const row of changed) lines.push(`· ${row.school} · ${row.day}${row.note ? ` · ${row.note}` : ''}`)
    lines.push('')
  }

  lines.push(`打开雷达查看：${SITE_URL}`)
  return lines.join('\n')
}

/* ─── 配置读取 ─────────────────────────────────────────── */

type RemoteResult =
  | { state: 'ok'; config: MailConfig }
  | { state: 'off' }
  | { state: 'fail'; message: string }

/** 最近一次读配置失败的原因，供 CLI 回报给看板 */
let lastConfigError = ''

export function mailConfigError(): string {
  return lastConfigError
}

/**
 * 优先读看板里维护的配置（D1），失败时回退到 SMTP_* 环境变量。
 * 看板里明确关掉推送时不再回退，避免用户关了还收到信。
 */
export async function readMailConfig(): Promise<MailConfig | null> {
  const key = (process.env.ZSB_MAIL_KEY || '').trim()
  if (key) {
    const remote = await readRemoteMailConfig(key)
    if (remote.state === 'ok') return remote.config
    if (remote.state === 'fail') {
      lastConfigError = remote.message
      console.warn(`看板邮件配置不可用，改用环境变量：${remote.message}`)
    }
    if (remote.state === 'off') return null
  }
  return readEnvMailConfig()
}

async function readRemoteMailConfig(key: string): Promise<RemoteResult> {
  const base = (process.env.ZSB_WORKER_URL || DEFAULT_WORKER).replace(/\/$/, '')

  try {
    const res = await fetch(`${base}/api/mail/feed?key=${encodeURIComponent(key)}`, {
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      return { state: 'fail', message: `HTTP ${res.status} ${detail.slice(0, 120)}` }
    }

    const data = (await res.json()) as {
      enabled?: boolean
      host?: string
      port?: number
      user?: string
      pass?: string
      fromName?: string
      missing?: string[]
      recipients?: string[]
      testRequestedAt?: string | null
    }

    // 关掉推送时仍允许发测试邮件，方便先验证配置
    if (!data.enabled && !data.testRequestedAt) return { state: 'off' }

    const to = (data.recipients || []).filter(Boolean)
    if (!data.user || !data.pass || to.length === 0) {
      const missing = data.missing?.length
        ? data.missing
        : [
            ...(!data.user ? ['发件邮箱'] : []),
            ...(!data.pass ? ['授权码'] : []),
            ...(to.length === 0 ? ['收件人'] : []),
          ]
      return { state: 'fail', message: `看板里还缺：${missing.join('、')}` }
    }

    return {
      state: 'ok',
      config: {
        host: data.host || 'smtp.qq.com',
        port: Number(data.port) || 465,
        user: data.user,
        pass: data.pass,
        from: data.user,
        fromName: data.fromName || '护理专升本雷达',
        to,
        enabled: !!data.enabled,
        testRequested: !!data.testRequestedAt,
        workerUrl: base,
        feedKey: key,
      },
    }
  } catch (err) {
    return { state: 'fail', message: (err as Error).message }
  }
}

function readEnvMailConfig(): MailConfig | null {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_TO, MAIL_FROM } = process.env
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS || !MAIL_TO) return null
  return {
    host: SMTP_HOST,
    port: Number(SMTP_PORT ?? 465),
    user: SMTP_USER,
    pass: SMTP_PASS,
    from: MAIL_FROM ?? SMTP_USER,
    fromName: '护理专升本雷达',
    to: MAIL_TO.split(',').map((s) => s.trim()).filter(Boolean),
    enabled: true,
    testRequested: false,
  }
}

/* ─── 发送 ─────────────────────────────────────────────── */

async function createTransport(config: MailConfig) {
  const nodemailer = await import('nodemailer')
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    auth: { user: config.user, pass: config.pass },
  })
}

function fromField(config: MailConfig): string {
  return config.fromName ? `"${config.fromName}" <${config.from}>` : config.from
}

/** 发送成功后写 notify_log，保证同一条只推一次 */
export async function sendMail(
  db: DatabaseSync,
  config: MailConfig,
  payload: NotifyPayload,
): Promise<void> {
  const transport = await createTransport(config)

  await transport.sendMail({
    from: fromField(config),
    to: config.to.join(','),
    subject: buildSubject(payload),
    html: buildHtml(payload),
    text: buildText(payload),
  })

  for (const d of payload.docs) markNotified(db, d.id, 0, 'email')
  for (const v of payload.versions) markNotified(db, v.document_id, v.id, 'email')
}

export async function sendTestMail(config: MailConfig): Promise<void> {
  const transport = await createTransport(config)

  await transport.sendMail({
    from: fromField(config),
    to: config.to.join(','),
    subject: '【护理专升本雷达】测试邮件',
    text: [
      '邮件配置已经生效。',
      '',
      `之后有新公告时，会把「学校 · 更新日期」发到这个邮箱。`,
      `当前收件人：${config.to.join(', ')}`,
      '',
      `打开雷达查看：${SITE_URL}`,
    ].join('\n'),
    html: `<!DOCTYPE html>
<html><body style="margin:0;padding:0;background:#f5f6f8;font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;">
  <div style="max-width:560px;margin:0 auto;background:#fff;padding:26px 24px;">
    <div style="font-size:13px;color:#888;letter-spacing:1px;">广东省护理专升本 · 官方信息雷达</div>
    <div style="font-size:15px;color:#111;margin-top:20px;font-weight:600;">邮件配置已经生效</div>
    <div style="font-size:13px;color:#555;line-height:1.9;margin-top:10px;">
      之后有新公告时，会把「学校 · 更新日期」发到这个邮箱。<br>
      当前收件人：${esc(config.to.join(', '))}
    </div>
    <div style="margin-top:22px;font-size:13px;">
      <a href="${esc(SITE_URL)}" style="color:#1a4fd6;">打开雷达查看 →</a>
    </div>
  </div>
</body></html>`,
  })
}

/** 把发送结果回报给看板（失败不影响主流程） */
export async function reportSend(
  config: MailConfig,
  patch: { count?: number; test?: boolean; error?: string },
): Promise<void> {
  if (!config.workerUrl || !config.feedKey) return
  await reportWith(config.workerUrl, config.feedKey, patch)
}

/**
 * 配置本身不完整时也要回报，否则看板只会显示「还没推送过」，
 * 用户根本看不出是发件邮箱/授权码/收件人没填。
 */
export async function reportMailIssue(key: string, message: string): Promise<void> {
  const base = (process.env.ZSB_WORKER_URL || DEFAULT_WORKER).replace(/\/$/, '')
  await reportWith(base, key, { error: message })
}

async function reportWith(
  base: string,
  key: string,
  patch: { count?: number; test?: boolean; error?: string },
): Promise<void> {
  try {
    await fetch(`${base}/api/mail/report?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...patch, sentAt: new Date().toISOString() }),
      signal: AbortSignal.timeout(10000),
    })
  } catch {
    /* 看板状态更新失败无所谓，不影响邮件已经发出的事实 */
  }
}
