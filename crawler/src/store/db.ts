import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sources (
  code        TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  org         TEXT NOT NULL,
  org_type    TEXT NOT NULL,
  list_url    TEXT NOT NULL,
  last_run_at TEXT,
  last_ok_at  TEXT,
  last_error  TEXT
);

CREATE TABLE IF NOT EXISTS documents (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  source_code       TEXT NOT NULL,
  url               TEXT NOT NULL,
  url_hash          TEXT NOT NULL UNIQUE,
  all_urls          TEXT NOT NULL DEFAULT '[]',
  title             TEXT NOT NULL,
  title_key         TEXT NOT NULL,
  published_at      TEXT,
  fetched_at        TEXT NOT NULL,
  body_text         TEXT,
  body_hash         TEXT,
  attach_hash       TEXT,
  dedupe_key        TEXT UNIQUE,
  is_nursing        INTEGER NOT NULL DEFAULT 0,
  detail_checked_at TEXT,
  body_source       TEXT NOT NULL DEFAULT 'html',
  external_url      TEXT,
  ownership         TEXT
);
CREATE INDEX IF NOT EXISTS idx_doc_published ON documents(published_at DESC);
CREATE INDEX IF NOT EXISTS idx_doc_source ON documents(source_code);

CREATE TABLE IF NOT EXISTS document_versions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL,
  captured_at TEXT NOT NULL,
  body_hash   TEXT,
  body_text   TEXT,
  attach_hash TEXT,
  change_type TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ver_doc ON document_versions(document_id, captured_at DESC);

CREATE TABLE IF NOT EXISTS attachments (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id   INTEGER NOT NULL,
  name          TEXT NOT NULL,
  ext           TEXT,
  remote_url    TEXT NOT NULL,
  storage_path  TEXT,
  size_bytes    INTEGER,
  sha256        TEXT,
  download_ok   INTEGER NOT NULL DEFAULT 0,
  downloaded_at TEXT,
  download_status TEXT NOT NULL DEFAULT 'pending',
  error_text    TEXT
);
CREATE INDEX IF NOT EXISTS idx_att_doc ON attachments(document_id);

CREATE TABLE IF NOT EXISTS notify_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER,
  version_id  INTEGER,
  sent_at     TEXT NOT NULL,
  channel     TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_notify_unique ON notify_log(document_id, version_id);
`

export interface DocumentRow {
  id: number
  source_code: string
  url: string
  url_hash: string
  all_urls: string
  title: string
  title_key: string
  published_at: string | null
  fetched_at: string
  body_text: string | null
  body_hash: string | null
  attach_hash: string | null
  dedupe_key: string | null
  is_nursing: number
  detail_checked_at: string | null
  body_source: string
  external_url: string | null
  ownership: string | null
}

const DB_PATH = resolve(process.cwd(), 'data', 'zsb.db')

export function openDb(path = DB_PATH): DatabaseSync {
  mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode = WAL')
  db.exec(SCHEMA)
  ensureColumn(db, 'attachments', 'download_status', "TEXT NOT NULL DEFAULT 'pending'")
  ensureColumn(db, 'attachments', 'error_text', 'TEXT')
  ensureColumn(db, 'documents', 'body_source', "TEXT NOT NULL DEFAULT 'html'")
  ensureColumn(db, 'documents', 'external_url', 'TEXT')
  ensureColumn(db, 'documents', 'ownership', 'TEXT')
  return db
}

/** 老库补列。SQLite 的 ALTER TABLE 不支持 IF NOT EXISTS，只能先查后加。 */
function ensureColumn(db: DatabaseSync, table: string, column: string, ddl: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
  if (cols.some((c) => c.name === column)) return
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`)
}

export function findByUrlHash(db: DatabaseSync, urlHash: string): DocumentRow | undefined {
  return db.prepare('SELECT * FROM documents WHERE url_hash = ?').get(urlHash) as
    | DocumentRow
    | undefined
}

export function findByDedupeKey(db: DatabaseSync, key: string): DocumentRow | undefined {
  return db.prepare('SELECT * FROM documents WHERE dedupe_key = ?').get(key) as
    | DocumentRow
    | undefined
}

export interface InsertDocumentInput {
  sourceCode: string
  url: string
  urlHash: string
  title: string
  titleKey: string
  publishedAt: string | null
  bodyText: string
  bodyHash: string
  attachHash: string | null
  dedupeKey: string | null
  isNursing: boolean
  bodySource: 'html' | 'external'
  externalUrl: string | null
  ownership: string | null
}

export function insertDocument(db: DatabaseSync, input: InsertDocumentInput): number {
  const now = new Date().toISOString()
  const res = db
    .prepare(
      `INSERT INTO documents
       (source_code, url, url_hash, all_urls, title, title_key, published_at, fetched_at,
        body_text, body_hash, attach_hash, dedupe_key, is_nursing, detail_checked_at,
        body_source, external_url, ownership)
       VALUES (?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.sourceCode,
      input.url,
      input.urlHash,
      input.title,
      input.titleKey,
      input.publishedAt,
      now,
      input.bodyText,
      input.bodyHash,
      input.attachHash,
      input.dedupeKey,
      input.isNursing ? 1 : 0,
      now,
      input.bodySource,
      input.externalUrl,
      input.ownership,
    )
  return Number(res.lastInsertRowid)
}

/**
 * 按院校名单刷新某个信息源下全部公告的办学性质。
 * 每次抓取都会跑一遍，名单调整后历史公告的标签也会跟着变。
 */
export function syncSourceOwnership(
  db: DatabaseSync,
  sourceCode: string,
  ownership: string | null,
): number {
  const res = db
    .prepare('UPDATE documents SET ownership = ? WHERE source_code = ? AND ownership IS NOT ?')
    .run(ownership, sourceCode, ownership)
  return Number(res.changes)
}

export function updateDocumentContent(
  db: DatabaseSync,
  id: number,
  patch: { bodyText: string; bodyHash: string; attachHash: string | null; isNursing: boolean },
): void {
  db.prepare(
    `UPDATE documents
     SET body_text = ?, body_hash = ?, attach_hash = ?, is_nursing = ?, detail_checked_at = ?
     WHERE id = ?`,
  ).run(
    patch.bodyText,
    patch.bodyHash,
    patch.attachHash,
    patch.isNursing ? 1 : 0,
    new Date().toISOString(),
    id,
  )
}

export function markDetailChecked(db: DatabaseSync, id: number): void {
  db.prepare('UPDATE documents SET detail_checked_at = ? WHERE id = ?').run(
    new Date().toISOString(),
    id,
  )
}

export function appendAlternateUrl(db: DatabaseSync, id: number, url: string): void {
  const row = db.prepare('SELECT all_urls FROM documents WHERE id = ?').get(id) as
    | { all_urls: string }
    | undefined
  if (!row) return
  const list: string[] = JSON.parse(row.all_urls)
  if (list.includes(url)) return
  list.push(url)
  db.prepare('UPDATE documents SET all_urls = ? WHERE id = ?').run(JSON.stringify(list), id)
}

export function insertVersion(
  db: DatabaseSync,
  input: {
    documentId: number
    bodyHash: string | null
    bodyText: string | null
    attachHash: string | null
    changeType: 'body' | 'attachment' | 'both'
  },
): number {
  const res = db
    .prepare(
      `INSERT INTO document_versions
       (document_id, captured_at, body_hash, body_text, attach_hash, change_type)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.documentId,
      new Date().toISOString(),
      input.bodyHash,
      input.bodyText,
      input.attachHash,
      input.changeType,
    )
  return Number(res.lastInsertRowid)
}

export function upsertAttachments(
  db: DatabaseSync,
  documentId: number,
  items: { name: string; ext: string; remoteUrl: string }[],
): void {
  const exists = db.prepare(
    'SELECT id FROM attachments WHERE document_id = ? AND remote_url = ?',
  )
  const insert = db.prepare(
    'INSERT INTO attachments (document_id, name, ext, remote_url) VALUES (?, ?, ?, ?)',
  )
  for (const a of items) {
    if (exists.get(documentId, a.remoteUrl)) continue
    insert.run(documentId, a.name, a.ext, a.remoteUrl)
  }
}

export function touchSource(
  db: DatabaseSync,
  code: string,
  name: string,
  org: string,
  orgType: string,
  listUrl: string,
): void {
  db.prepare(
    `INSERT INTO sources (code, name, org, org_type, list_url)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(code) DO UPDATE SET name = excluded.name, list_url = excluded.list_url`,
  ).run(code, name, org, orgType, listUrl)
}

export function recordSourceRun(
  db: DatabaseSync,
  code: string,
  error: string | null,
): void {
  const now = new Date().toISOString()
  if (error) {
    db.prepare('UPDATE sources SET last_run_at = ?, last_error = ? WHERE code = ?').run(
      now,
      error.slice(0, 500),
      code,
    )
  } else {
    db.prepare(
      'UPDATE sources SET last_run_at = ?, last_ok_at = ?, last_error = NULL WHERE code = ?',
    ).run(now, now, code)
  }
}

export function countDocuments(db: DatabaseSync): number {
  const row = db.prepare('SELECT COUNT(*) AS n FROM documents').get() as { n: number }
  return row.n
}

export interface AttachmentRow {
  id: number
  document_id: number
  name: string
  ext: string | null
  remote_url: string
  storage_path: string | null
  size_bytes: number | null
  sha256: string | null
  download_ok: number
  downloaded_at: string | null
  download_status: string
  error_text: string | null
}

/** 待处理附件，连同所属公告地址一起取出——博达的非直链需要它做 Referer */
export function listPendingAttachments(
  db: DatabaseSync,
  limit: number,
): (AttachmentRow & { doc_url: string })[] {
  return db
    .prepare(
      `SELECT a.*, d.url AS doc_url
       FROM attachments a JOIN documents d ON d.id = a.document_id
       WHERE a.download_status = 'pending'
       ORDER BY a.id LIMIT ?`,
    )
    .all(limit) as unknown as (AttachmentRow & { doc_url: string })[]
}

export function markAttachmentOk(
  db: DatabaseSync,
  id: number,
  patch: { storagePath: string; sizeBytes: number; sha256: string },
): void {
  db.prepare(
    `UPDATE attachments
     SET storage_path = ?, size_bytes = ?, sha256 = ?, download_ok = 1,
         downloaded_at = ?, download_status = 'ok', error_text = NULL
     WHERE id = ?`,
  ).run(patch.storagePath, patch.sizeBytes, patch.sha256, new Date().toISOString(), id)
}

/** 站点开了验证码/防盗链，文件只能去官网点。这不是错误，是稳定的终态。 */
export function markAttachmentExternal(db: DatabaseSync, id: number, reason: string): void {
  db.prepare("UPDATE attachments SET download_status = 'external', error_text = ? WHERE id = ?").run(
    reason,
    id,
  )
}

export function markAttachmentFailed(db: DatabaseSync, id: number, reason: string): void {
  db.prepare("UPDATE attachments SET download_status = 'failed', error_text = ? WHERE id = ?").run(
    reason.slice(0, 300),
    id,
  )
}

/** 原件已从站点下线（404 / 域名停用）。历史公告常见，不是抓取故障。 */
export function markAttachmentGone(db: DatabaseSync, id: number, reason: string): void {
  db.prepare("UPDATE attachments SET download_status = 'gone', error_text = ? WHERE id = ?").run(
    reason.slice(0, 300),
    id,
  )
}

export function countAttachmentsByStatus(db: DatabaseSync): Record<string, number> {
  const rows = db
    .prepare('SELECT download_status AS s, COUNT(*) AS n FROM attachments GROUP BY download_status')
    .all() as { s: string; n: number }[]
  return Object.fromEntries(rows.map((r) => [r.s, r.n]))
}

export interface NotifyDocument {
  id: number
  source_code: string
  title: string
  url: string
  published_at: string | null
  fetched_at: string
  body_text: string | null
  is_nursing: number
  body_source: string
  external_url: string | null
  att_count: number
}

/**
 * 尚未推送过的公告。
 * version_id 用 0 表示「公告本体」，因为 SQLite 的唯一索引不拦 NULL，
 * 用 NULL 会让同一条公告被反复推送。
 */
export function listUnnotifiedDocuments(db: DatabaseSync, sinceIso: string): NotifyDocument[] {
  return db
    .prepare(
      `SELECT d.id, d.source_code, d.title, d.url, d.published_at, d.fetched_at,
              d.body_text, d.is_nursing, d.body_source, d.external_url,
              (SELECT COUNT(*) FROM attachments a WHERE a.document_id = d.id) AS att_count
       FROM documents d
       LEFT JOIN notify_log n ON n.document_id = d.id AND n.version_id = 0
       WHERE n.id IS NULL AND d.fetched_at >= ?
       ORDER BY d.published_at DESC, d.id DESC`,
    )
    .all(sinceIso) as unknown as NotifyDocument[]
}

export interface NotifyVersion {
  id: number
  document_id: number
  captured_at: string
  change_type: string
  title: string
  url: string
  source_code: string
  body_text: string | null
}

export function listUnnotifiedVersions(db: DatabaseSync, sinceIso: string): NotifyVersion[] {
  return db
    .prepare(
      `SELECT v.id, v.document_id, v.captured_at, v.change_type, v.body_text,
              d.title, d.url, d.source_code
       FROM document_versions v
       JOIN documents d ON d.id = v.document_id
       LEFT JOIN notify_log n ON n.version_id = v.id
       WHERE n.id IS NULL AND v.captured_at >= ?
       ORDER BY v.captured_at DESC`,
    )
    .all(sinceIso) as unknown as NotifyVersion[]
}

export function markNotified(
  db: DatabaseSync,
  documentId: number,
  versionId: number,
  channel: string,
): void {
  db.prepare(
    'INSERT OR IGNORE INTO notify_log (document_id, version_id, sent_at, channel) VALUES (?, ?, ?, ?)',
  ).run(documentId, versionId, new Date().toISOString(), channel)
}
