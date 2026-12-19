import { openDb } from './store/db.js'

/**
 * 数据检查工具
 *   npm run inspect            最近 20 条概览
 *   npm run inspect -- 50      最近 50 条
 *   npm run inspect -- --body  附带正文前 200 字，用于确认正文抽取是否正确
 *   npm run inspect -- --att   只看附件：状态分布与失败原因
 */
const args = process.argv.slice(2)
const withBody = args.includes('--body')
const onlyAtt = args.includes('--att')
const limit = Number(args.find((a) => /^\d+$/.test(a)) ?? '20')

const db = openDb()

if (!onlyAtt) {
  const rows = db
    .prepare(
      `SELECT d.id, d.source_code, d.title, d.published_at, d.body_text, d.is_nursing,
              d.all_urls,
              (SELECT COUNT(*) FROM attachments a WHERE a.document_id = d.id) AS att_count
       FROM documents d
       ORDER BY d.published_at DESC, d.id DESC
       LIMIT ?`,
    )
    .all(limit) as {
    id: number
    source_code: string
    title: string
    published_at: string | null
    body_text: string | null
    is_nursing: number
    all_urls: string
    att_count: number
  }[]

  console.log(`\n共 ${rows.length} 条：\n`)
  for (const r of rows) {
    const dupCount = JSON.parse(r.all_urls).length
    const flags = [
      r.is_nursing ? '护理' : '—',
      r.att_count > 0 ? `附件×${r.att_count}` : '无附件',
      dupCount > 1 ? `重复源×${dupCount}` : '',
    ]
      .filter(Boolean)
      .join(' · ')

    console.log(`[${r.published_at ?? '无日期'}] ${r.title}`)
    console.log(`   ${r.source_code} · 正文 ${(r.body_text ?? '').length} 字 · ${flags}`)
    if (withBody) {
      const preview = (r.body_text ?? '').slice(0, 200).replace(/\n/g, ' ')
      console.log(`   正文: ${preview}`)
    }
  }
}

const statusRows = db
  .prepare('SELECT download_status AS s, COUNT(*) AS n FROM attachments GROUP BY download_status')
  .all() as { s: string; n: number }[]

console.log(`\n附件状态：${statusRows.map((r) => `${r.s}=${r.n}`).join(' · ') || '（空）'}`)

const broken = db
  .prepare(
    `SELECT d.source_code, a.name, a.remote_url, a.download_status, a.error_text
     FROM attachments a JOIN documents d ON d.id = a.document_id
     WHERE a.download_status IN ('failed', 'gone', 'external')
     ORDER BY CASE a.download_status WHEN 'failed' THEN 0 WHEN 'gone' THEN 1 ELSE 2 END, a.id`,
  )
  .all() as {
  source_code: string
  name: string
  remote_url: string
  download_status: string
  error_text: string | null
}[]

if (onlyAtt && broken.length > 0) {
  console.log(`\n未镜像的附件 ${broken.length} 个：`)
  for (const b of broken) {
    console.log(`  [${b.download_status}] ${b.name}`)
    console.log(`    ${b.error_text ?? ''}  ${b.remote_url}`)
  }
}

const ver = db.prepare('SELECT COUNT(*) AS n FROM document_versions').get() as { n: number }
console.log(`\n变更快照 ${ver.n} 条`)
