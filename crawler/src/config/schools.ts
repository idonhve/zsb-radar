/**
 * 院校名单：公办 / 民办。
 *
 * 这里只维护校名，公告标签由爬虫按校名自动写回，
 * 新增加院校时把名字加到对应数组即可，不用逐条改数据。
 */
export const PUBLIC_COLLEGES = [
  '广东医科大学',
  '深圳职业技术大学',
  '肇庆医学院',
]

export const PRIVATE_COLLEGES = [
  '湛江科技学院',
  '广州新华学院',
  '广州南方学院',
  '珠海科技学院',
  '广州科技职业技术大学',
  '广州华立学院',
  '广州华商学院',
]

export type Ownership = 'public' | 'private'

const OWNERSHIP_BY_ORG = new Map<string, Ownership>([
  ...PUBLIC_COLLEGES.map((name) => [name, 'public'] as const),
  ...PRIVATE_COLLEGES.map((name) => [name, 'private'] as const),
])

/** 省考试院这类非院校机构返回 null */
export function ownershipOf(org: string): Ownership | null {
  return OWNERSHIP_BY_ORG.get(org) ?? null
}
