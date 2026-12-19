import { openDb } from './db.js'

/**
 * 把 WAL 里的改动并回主库文件。
 * 库开着 WAL 模式，直接拷 zsb.db 会丢掉最近一次写入，
 * 共享数据库（state 分支）之前必须先跑这一步。
 */
const db = openDb()
db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
db.close()
console.log('数据库已合并，可以安全复制。')
