import type { SourceConfig } from '../adapters/types.js'

/** 2026 年广东省招护理学专业的院校，2027 年名单发布后在此更新 */
export const NURSING_SCHOOLS = [
  '广东医科大学',
  '深圳职业技术大学',
  '肇庆医学院',
  '湛江科技学院',
  '珠海科技学院',
  '广州新华学院',
  '广州南方学院',
  '广州华立学院',
  '广州华商学院',
  '广州科技职业技术大学',
]

export interface FilterVerdict {
  include: boolean
  reason: string
}

/**
 * 专业课资料是否与护理无关。
 *
 * 湛江科技学院这类「整栏只放专升本」的源里，会同时挂出十几个专业的考试大纲
 * （Python、园林花卉学、日语……），对护理考生全是噪声。
 * 但要注意区分两种：
 *   《Python程序设计》考试大纲        单专业资料，非护理的一律排除
 *   2026年普通专升本招生拟校考专业考试大纲、参考书   汇总页，通常含护理学，必须保留
 * 判据是标题里有没有书名号。
 */
const MAJOR_SPECIFIC = /考试大纲|考试要求|考试科目|专业综合|校考科目|专业课/
const SINGLE_MAJOR = /《[^》]+》/
const NURSING_WORD = /护理|助产/

export function isOffTopicForNursing(title: string): boolean {
  if (NURSING_WORD.test(title)) return false
  if (!MAJOR_SPECIFIC.test(title)) return false
  return SINGLE_MAJOR.test(title)
}

/**
 * 关键词过滤。排除优先于收录——省考试院栏目里高考类公告占九成，
 * 只靠 include 会漏进来大量无关内容。
 */
export function shouldInclude(source: SourceConfig, title: string): FilterVerdict {
  const hitExclude = source.keywordExclude.find((kw) => title.includes(kw))
  if (hitExclude) return { include: false, reason: `排除词「${hitExclude}」` }

  if (source.orgType === 'college' && isOffTopicForNursing(title)) {
    return { include: false, reason: '非护理专业的专业课资料' }
  }

  if (source.keywordInclude.length === 0) {
    return { include: true, reason: '栏目免过滤' }
  }

  const hitInclude = source.keywordInclude.find((kw) => title.includes(kw))
  if (!hitInclude) return { include: false, reason: '未命中收录词' }

  return { include: true, reason: `命中「${hitInclude}」` }
}

/**
 * 护理相关性。
 *
 * 省考试院发布的专升本文件是通用政策（报名条件、考试安排、投档线），
 * 对所有专业都适用，因此一律视为相关——否则护理考生会漏掉最核心的文件。
 * 院校源则取决于该校是否招护理学专业。
 */
export function isNursingRelevant(source: SourceConfig, title: string, body: string): boolean {
  if (source.orgType === 'province') {
    return true
  }
  return NURSING_SCHOOLS.includes(source.org)
}

/** 省考试院通用文件里是否明确提到护理，用于前端「护理专属」标记 */
export function mentionsNursing(title: string, body: string): boolean {
  return /护理|助产/.test(title) || /护理学|助产学/.test(body.slice(0, 4000))
}
