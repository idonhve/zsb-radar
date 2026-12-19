import { createHash } from 'node:crypto'

/** 全角转半角，仅处理 ASCII 可见区与全角空格 */
function toHalfWidth(input: string): string {
  return input
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ')
}

/**
 * 标题归一化：用于跨栏目去重。
 * 省考试院同一篇通知在不同栏目有不同 URL/ID，标题与日期一致，
 * 因此去重键必须是「归一化标题 + 发布日期」而不是 URL。
 */
export function normalizeTitle(title: string): string {
  let s = toHalfWidth(title)
  s = s.replace(/\s+/g, '')
  s = s.replace(/[，。、；：""''《》〈〉()（）\[\]【】—－\-·・,.;:!?"'<>]/g, '')
  s = s.toLowerCase()
  s = s.replace(/^关于印发/, '')
  s = s.replace(/^关于/, '')
  s = s.replace(/的通知$/, '')
  s = s.replace(/的通告$/, '')
  s = s.replace(/的公告$/, '')
  return s
}

export function sha256(input: string | Buffer): string {
  return createHash('sha256').update(input).digest('hex')
}

/**
 * 清理标题。部分站点把换行写成转义后的 &lt;br/&gt;，
 * cheerio 取 text() 时会还原成字面量标签，必须剥掉。
 */
export function cleanTitle(raw: string): string {
  return raw
    .replace(/<[^>]{0,40}>/g, ' ')
    .replace(/&[a-z#0-9]{2,8};/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/([\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g, '$1')
    .trim()
}

/** 正文文本归一化：折叠空白、去除零宽字符，用于稳定 hash */
export function normalizeBody(text: string): string {
  return text
    .replace(/[\u200b-\u200f\ufeff]/g, '')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .trim()
}

/**
 * 从任意常见格式解析日期，统一输出 YYYY-MM-DD。
 * 支持：2026-12-16 / 2026/12/16 / 2026年12月16日 / 2026.12.16
 * 以及「05 2026-12」（日 + 年月）这类倒装写法。
 */
export function parseDate(raw: string | null | undefined): string | null {
  if (!raw) return null
  const s = toHalfWidth(raw).replace(/\s+/g, ' ').trim()

  const ymd = s.match(/(20\d{2})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/)
  if (ymd) return pad(ymd[1], ymd[2], ymd[3])

  const dmy = s.match(/^(\d{1,2})\s+(20\d{2})\s*[-/.年]\s*(\d{1,2})/)
  if (dmy) return pad(dmy[2], dmy[3], dmy[1])

  return null
}

function pad(y: string, m: string, d: string): string {
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
}

/** 提取正文纯文本，压缩空白 */
export function collapseText(text: string): string {
  return normalizeBody(text)
}
