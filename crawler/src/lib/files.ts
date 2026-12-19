import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

/** 文件头签名。用来识破「HTTP 200 但返回一张 HTML 错误页」这种伪成功。 */
const MAGIC: { ext: string[]; bytes: number[] }[] = [
  { ext: ['pdf'], bytes: [0x25, 0x50, 0x44, 0x46] }, // %PDF
  { ext: ['docx', 'xlsx', 'pptx', 'zip'], bytes: [0x50, 0x4b, 0x03, 0x04] }, // PK..
  { ext: ['doc', 'xls', 'ppt'], bytes: [0xd0, 0xcf, 0x11, 0xe0] }, // OLE 复合文档
  { ext: ['rar'], bytes: [0x52, 0x61, 0x72, 0x21] },
  { ext: ['7z'], bytes: [0x37, 0x7a, 0xbc, 0xaf] },
]

export function isRealFile(buffer: Buffer): boolean {
  if (buffer.length < 8) return false
  return MAGIC.some((m) => m.bytes.every((b, i) => buffer[i] === b))
}

export function sha256Of(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex')
}

const FILES_ROOT = resolve(process.cwd(), 'data', 'files')

/** 按内容寻址存储：同一份文件只落一份盘，跨公告复用。 */
export function saveFile(buffer: Buffer, sha256: string, ext: string): string {
  const name = ext ? `${sha256}.${ext}` : sha256
  const full = resolve(FILES_ROOT, sha256.slice(0, 2), name)
  mkdirSync(dirname(full), { recursive: true })
  if (!existsSync(full)) writeFileSync(full, buffer)
  return full
}

export function sizeOf(buffer: Buffer): number {
  return buffer.length
}
