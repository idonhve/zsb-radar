import { ENABLED_SOURCES } from './config/sources.js'
import {
  buildHtml,
  buildSubject,
  buildText,
  collectPending,
  mailConfigError,
  readMailConfig,
  reportMailIssue,
  reportSend,
  sendMail,
  sendTestMail,
  setSourceLabels,
} from './pipeline/notify.js'
import { openDb, markNotified } from './store/db.js'

/**
 * 推送未发送的新公告与变更。
 *   npm run notify                 发送邮件（未配置时打印到控制台）
 *   npm run notify -- --hours=24   只看最近 24 小时入库的
 *   npm run notify -- --preview    只预览不发送，也不写 notify_log
 *   npm run notify -- --seed       把现有全部标记为已推送，不发邮件（首次部署用）
 *
 * 邮件配置优先从看板（Cloudflare D1）读取，需要环境变量 ZSB_MAIL_KEY；
 * 读不到时回退到 SMTP_* 环境变量。
 */
const args = process.argv.slice(2)
const preview = args.includes('--preview')
const seed = args.includes('--seed')
const hoursArg = args.find((a) => a.startsWith('--hours='))
const hours = hoursArg ? Number(hoursArg.split('=')[1]) : 48

// 邮件里只写学校名，不带栏目
setSourceLabels(Object.fromEntries(ENABLED_SOURCES.map((s) => [s.code, s.org])))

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

if (preview) {
  console.log(`\n主题: ${buildSubject(payload)}\n`)
  console.log(buildText(payload))
  console.log('\n--- HTML 长度', buildHtml(payload).length, '字节（预览模式，未发送）')
  process.exit(0)
}

const config = await readMailConfig()

if (!config) {
  console.log('\n没有可用的邮件配置（看板里没开、没填完整，或没配 SMTP 环境变量）。')
  // 配置缺失的原因写回看板，否则用户只看到「还没推送过」，不知道缺哪一项
  const key = (process.env.ZSB_MAIL_KEY || '').trim()
  if (key && mailConfigError()) await reportMailIssue(key, mailConfigError())
  if (payload.docs.length || payload.versions.length) {
    console.log(`待推送：新增 ${payload.docs.length} 条，变更 ${payload.versions.length} 条，以下只打印不发送：\n`)
    console.log(buildText(payload))
  }
  console.log('\n配置方式：打开看板的「邮件推送」填 QQ 邮箱和授权码。')
  process.exit(0)
}

if (config.testRequested) {
  console.log(`看板请求了测试邮件，发送到 ${config.to.join(', ')}`)
  try {
    await sendTestMail(config)
    await reportSend(config, { test: true, count: 0 })
    console.log('测试邮件已发送。')
  } catch (err) {
    await reportSend(config, { test: true, error: (err as Error).message })
    console.error(`测试邮件发送失败：${(err as Error).message}`)
    process.exit(1)
  }
}

if (!config.enabled) {
  console.log('看板里的「有新公告时发邮件」是关闭状态，本次只处理测试邮件。')
  process.exit(0)
}

if (payload.docs.length === 0 && payload.versions.length === 0) {
  console.log(`最近 ${hours} 小时内没有需要推送的内容。`)
  process.exit(0)
}

console.log(`待推送：新增 ${payload.docs.length} 条，变更 ${payload.versions.length} 条`)

try {
  await sendMail(db, config, payload)
  await reportSend(config, { count: payload.docs.length + payload.versions.length })
  console.log(`已发送到 ${config.to.join(', ')}`)
} catch (err) {
  await reportSend(config, { error: (err as Error).message })
  throw err
}
