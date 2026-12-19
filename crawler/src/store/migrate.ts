import { countDocuments, openDb } from './db.js'

const db = openDb()
const tables = db
  .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
  .all() as { name: string }[]

console.log('建表完成:', tables.map((t) => t.name).join(', '))
console.log('当前公告数:', countDocuments(db))
