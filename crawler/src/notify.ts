import { ENABLED_SOURCES } from './config/sources.js'
import {
  buildHtml,
  buildSubject,
  buildText,
  collectPending,
  readMailConfig,
  sendMail,
  setSourceLabels,
} from './pipeline/notify.js'
import { openDb, markNotified } from './store/db.js'

/**
 * 推送未发送的新公告与变更。
 *   npm run notify                 发送邮件（未配置 SMTP 时打印到控制台）
 *   npm run notify -- --hours=24   只看最近 24 小时入库的
 *   npm run notify -- --preview    只预览不发送，也不写 notify_log
 *   npm run notify -- --seed       把现有全部标记为已推送，不发邮件（首次部署用）
 */
const args = process.argv.slice(2)
const preview = args.includes('--preview')
const seed = args.includes('--seed')
const hoursArg = args.find((a) => a.startsWith('--hours='))
const hours = hoursArg ? Number(hoursArg.split('=')[1]) : 48

setSourceLabels(Object.fromEntries(ENABLED_SOURCES.map((s) => [s.code, s.name])))

const db = openDb()

if (seed) {
  // 首次部署时库里已经攒了一批历史公告，直接推出去会变成 70 多封邮件。
  // 这个命令把它们全部标记为已读，之后只推真正新增的。
  const payload = collectPending(db, 24 * 365)
  for (const d of payload.docs) markNotified(db, d.id, 0, 'seed')
  for (const v of payload.versions) markNotified(db, v.document_id, v.id, 'seed')
  console.log(`已把 ${payload.docs.length} 条公告、${payload.versions.length} 条变更标记为已推送。`)
  process.exit(0)
}

const payload = collectPending(db, hours)

if (payload.docs.length === 0 && payload.versions.length === 0) {
  console.log(`最近 ${hours} 小时内没有需要推送的内容。`)
  process.exit(0)
}

console.log(`待推送：新增 ${payload.docs.length} 条，变更 ${payload.versions.length} 条`)

if (preview) {
  console.log(`\n主题: ${buildSubject(payload)}\n`)
  console.log(buildText(payload))
  console.log('\n--- HTML 长度', buildHtml(payload).length, '字节（预览模式，未发送）')
  process.exit(0)
}

const config = readMailConfig()

if (!config) {
  console.log('\n未配置 SMTP 环境变量，以下内容只打印不发送：\n')
  console.log(`主题: ${buildSubject(payload)}\n`)
  console.log(buildText(payload))
  console.log('\n配置方式见 crawler/README.md 的「邮件推送」一节。')
  process.exit(0)
}

await sendMail(db, config, payload)
console.log(`已发送到 ${config.to.join(', ')}`)
