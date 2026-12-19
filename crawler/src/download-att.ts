import { attachmentSummary, downloadPendingAttachments } from './pipeline/attachments.js'
import { openDb } from './store/db.js'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const retryFailed = args.includes('--retry-failed')
const limitArg = args.find((a) => a.startsWith('--limit='))
const limit = limitArg ? Number(limitArg.split('=')[1]) : 200

const db = openDb()

// 修好下载逻辑后，把之前失败的重新排进队列再跑一次
if (retryFailed) {
  const res = db
    .prepare("UPDATE attachments SET download_status = 'pending', error_text = NULL WHERE download_status = 'failed'")
    .run()
  console.log(`已把 ${res.changes} 个失败附件重新排队。`)
}

console.log(`附件状态（处理前）: ${attachmentSummary(db)}`)
console.log(`开始下载，上限 ${limit} 个${dryRun ? '（演练模式，不落盘）' : ''}\n`)

const stats = await downloadPendingAttachments(db, { limit, dryRun })

if (!dryRun) {
  console.log(
    `\n扫描 ${stats.scanned} | 落盘 ${stats.saved} | 需官网下载 ${stats.external}` +
      ` | 原件已下线 ${stats.gone} | 失败 ${stats.failed}` +
      ` | 共 ${(stats.bytes / 1048576).toFixed(2)} MB`,
  )
  console.log(`附件状态（处理后）: ${attachmentSummary(db)}`)
}
