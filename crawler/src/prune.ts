import { openDb } from './store/db.js'
import { SOURCES } from './config/sources.js'
import { shouldInclude } from './pipeline/filter.js'

/**
 * 按当前过滤规则清理历史数据。
 * 规则收紧后（比如排除了非护理专业的考试大纲），库里已经存在的旧条目
 * 不会自动消失，用这个命令清一次。
 *   npm run prune           只列出将被删除的条目
 *   npm run prune -- --apply 真正删除
 */
const apply = process.argv.includes('--apply')
const db = openDb()

const rows = db
  .prepare('SELECT id, source_code, title FROM documents ORDER BY id')
  .all() as { id: number; source_code: string; title: string }[]

const doomed: { id: number; title: string; reason: string }[] = []

for (const row of rows) {
  const source = SOURCES.find((s) => s.code === row.source_code)
  // 源已从配置里移除的，保留数据不动
  if (!source) continue

  const verdict = shouldInclude(source, row.title)
  if (!verdict.include) doomed.push({ id: row.id, title: row.title, reason: verdict.reason })
}

if (doomed.length === 0) {
  console.log('没有需要清理的条目。')
  process.exit(0)
}

console.log(`\n将清理 ${doomed.length} 条：`)
for (const d of doomed) {
  console.log(`  #${d.id} ${d.title.slice(0, 46)}  (${d.reason})`)
}

if (!apply) {
  console.log('\n这是演练。确认无误后加 --apply 执行删除。')
  process.exit(0)
}

const delAtt = db.prepare('DELETE FROM attachments WHERE document_id = ?')
const delVer = db.prepare('DELETE FROM document_versions WHERE document_id = ?')
const delNotify = db.prepare('DELETE FROM notify_log WHERE document_id = ?')
const delDoc = db.prepare('DELETE FROM documents WHERE id = ?')

for (const d of doomed) {
  delAtt.run(d.id)
  delVer.run(d.id)
  delNotify.run(d.id)
  delDoc.run(d.id)
}

const left = db.prepare('SELECT COUNT(*) AS n FROM documents').get() as { n: number }
console.log(`\n已删除 ${doomed.length} 条，剩余 ${left.n} 条。`)
