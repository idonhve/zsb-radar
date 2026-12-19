import type { SourceConfig } from '../adapters/types.js'

/**
 * 省考试院：所有专升本文件的标题都含「专升本」或「专插本」。
 * 不能用「征集志愿」「最低控制分数线」这类宽泛词——普通高考专科批次
 * 的通知同样含这些词，会造成大量误收。
 */
const PROVINCE_INCLUDE = ['专升本', '专插本']

const PROVINCE_EXCLUDE = [
  '艺术类',
  '体育类',
  '体育单招',
  '运动训练',
  '武术与民族传统体育',
  '飞行学员',
  '成人高校',
  '成人高考',
  '自学考试',
  '教师资格',
  '中等职业',
  '3+证书',
  '学业水平',
  '普通高考报名',
  '音乐类',
  '美术与设计',
  '书法类',
  '播音与主持',
  '表(导)演',
  '戏曲类',
]

/**
 * 院校站的招生栏目大多是高考/专升本混排，只认专升本专属词。
 * 「招生简章」「招生计划」看着精准，其实普通高考也用，会造成大量误收。
 */
const COLLEGE_INCLUDE = ['专升本', '专插本', '校考']

const COLLEGE_EXCLUDE = [
  '成人教育',
  '自学考试',
  '成人高考',
  '研究生',
  '普通高考录取',
  '3+证书',
  '春季高考',
  '自主招生',
  '退役士兵',
  '三二分段',
  '依据台湾',
  '台湾高中毕业生',
]

export const SOURCES: SourceConfig[] = [
  // ── 省考试院 ──────────────────────────────────────────────
  {
    code: 'eea-ptgk',
    name: '广东省教育考试院 · 普通高考',
    org: '广东省教育考试院',
    orgType: 'province',
    listUrl: 'https://eea.gd.gov.cn/ptgk/index.html',
    template: 'eea',
    keywordInclude: PROVINCE_INCLUDE,
    keywordExclude: PROVINCE_EXCLUDE,
    intervalMin: 30,
    recheckDays: 7,
    enabled: true,
  },
  {
    code: 'eea-tzgg',
    name: '广东省教育考试院 · 通知公告',
    org: '广东省教育考试院',
    orgType: 'province',
    listUrl: 'https://eea.gd.gov.cn/tzgg/index.html',
    template: 'eea',
    keywordInclude: PROVINCE_INCLUDE,
    keywordExclude: PROVINCE_EXCLUDE,
    intervalMin: 30,
    recheckDays: 7,
    enabled: true,
  },
  {
    code: 'eea-gkzl',
    name: '广东省教育考试院 · 公开专栏',
    org: '广东省教育考试院',
    orgType: 'province',
    listUrl: 'https://eea.gd.gov.cn/zwgk/gkzl/index.html',
    template: 'eea',
    keywordInclude: PROVINCE_INCLUDE,
    keywordExclude: PROVINCE_EXCLUDE,
    intervalMin: 60,
    recheckDays: 7,
    enabled: true,
  },

  // ── 博达 CMS ─────────────────────────────────────────────
  {
    code: 'gdmu-tzgg',
    name: '广东医科大学 · 通知公告',
    org: '广东医科大学',
    orgType: 'college',
    ownership: 'public',
    listUrl: 'https://zs.gdmu.edu.cn/tzgg.htm',
    template: 'boda',
    keywordInclude: COLLEGE_INCLUDE,
    keywordExclude: COLLEGE_EXCLUDE,
    intervalMin: 60,
    recheckDays: 3,
    enabled: true,
  },
  {
    code: 'gdmu-zsjz',
    name: '广东医科大学 · 专升本招生简章',
    org: '广东医科大学',
    orgType: 'college',
    ownership: 'public',
    listUrl: 'https://zs.gdmu.edu.cn/bkzn1/zsjz.htm',
    template: 'boda',
    // 该栏目本身只放专升本招生简章，不再按关键词过滤
    keywordInclude: [],
    keywordExclude: COLLEGE_EXCLUDE,
    intervalMin: 120,
    recheckDays: 3,
    enabled: true,
  },
  {
    code: 'szpu-zsdt',
    name: '深圳职业技术大学 · 招生动态',
    org: '深圳职业技术大学',
    orgType: 'college',
    ownership: 'public',
    listUrl: 'https://zhaosheng.szpu.edu.cn/zszn/zsdt.htm',
    template: 'boda',
    keywordInclude: COLLEGE_INCLUDE,
    keywordExclude: COLLEGE_EXCLUDE,
    intervalMin: 60,
    recheckDays: 3,
    enabled: true,
  },
  {
    code: 'zqmc-zszc',
    name: '肇庆医学院 · 招生政策',
    org: '肇庆医学院',
    orgType: 'college',
    ownership: 'public',
    listUrl: 'https://zhaosheng.zqmc.edu.cn/zszc.htm',
    template: 'boda',
    keywordInclude: COLLEGE_INCLUDE,
    keywordExclude: COLLEGE_EXCLUDE,
    intervalMin: 60,
    recheckDays: 3,
    enabled: true,
  },
  {
    code: 'zjkju-ptzsbzk',
    name: '湛江科技学院 · 普通专升本招考',
    org: '湛江科技学院',
    orgType: 'college',
    ownership: 'private',
    listUrl: 'https://zs.zjkju.edu.cn/ptzsbzk.htm',
    template: 'boda',
    keywordInclude: [],
    keywordExclude: COLLEGE_EXCLUDE,
    intervalMin: 60,
    recheckDays: 3,
    enabled: true,
  },
  {
    code: 'xhsysu-zsxx',
    name: '广州新华学院 · 招生信息',
    org: '广州新华学院',
    orgType: 'college',
    ownership: 'private',
    listUrl: 'https://zsb.xhsysu.edu.cn/zsxx.htm',
    template: 'boda',
    keywordInclude: COLLEGE_INCLUDE,
    keywordExclude: COLLEGE_EXCLUDE,
    intervalMin: 60,
    recheckDays: 3,
    enabled: true,
  },
  {
    code: 'nfu-zsjz',
    name: '广州南方学院 · 专升本招生简章',
    org: '广州南方学院',
    orgType: 'college',
    ownership: 'private',
    listUrl: 'https://zsb.nfu.edu.cn/zsxx/zsbzs/zsjz.htm',
    template: 'boda',
    keywordInclude: [],
    keywordExclude: COLLEGE_EXCLUDE,
    intervalMin: 120,
    recheckDays: 3,
    enabled: true,
  },

  // ── 苏迪 CMS（正文多为公众号外链）──────────────────────────
  {
    code: 'zcst-zsb',
    name: '珠海科技学院 · 专升本资讯',
    org: '珠海科技学院',
    orgType: 'college',
    ownership: 'private',
    listUrl: 'https://zsb.zcst.edu.cn/4470/list.htm',
    template: 'sudy',
    keywordInclude: COLLEGE_INCLUDE,
    keywordExclude: COLLEGE_EXCLUDE,
    intervalMin: 60,
    recheckDays: 3,
    enabled: true,
  },

  // ── 自研模板 ─────────────────────────────────────────────
  {
    code: 'gkd-channels4111',
    name: '广州科技职业技术大学 · 专升本',
    org: '广州科技职业技术大学',
    orgType: 'college',
    ownership: 'private',
    listUrl: 'https://zs.gkd.edu.cn/channels/4111.html',
    template: 'gkd',
    keywordInclude: COLLEGE_INCLUDE,
    keywordExclude: COLLEGE_EXCLUDE,
    intervalMin: 60,
    recheckDays: 3,
    enabled: true,
  },
  {
    code: 'hualixy-ptzsbzs',
    name: '广州华立学院 · 普通专升本招生',
    org: '广州华立学院',
    orgType: 'college',
    ownership: 'private',
    listUrl: 'https://www.hualixy.edu.cn/zsb/ptzsbzs',
    template: 'huali',
    keywordInclude: [],
    keywordExclude: COLLEGE_EXCLUDE,
    intervalMin: 120,
    recheckDays: 3,
    enabled: true,
  },
  {
    code: 'gzhs-zsyw',
    name: '广州华商学院 · 招生要闻',
    org: '广州华商学院',
    orgType: 'college',
    ownership: 'private',
    listUrl: 'https://zs.gzhs.edu.cn/zsyw.htm',
    template: 'gzhs',
    keywordInclude: COLLEGE_INCLUDE,
    keywordExclude: COLLEGE_EXCLUDE,
    intervalMin: 120,
    recheckDays: 3,
    enabled: true,
  },
]

export function getSource(code: string): SourceConfig {
  const found = SOURCES.find((s) => s.code === code)
  if (!found) throw new Error(`未知信息源: ${code}`)
  return found
}

export const ENABLED_SOURCES = SOURCES.filter((s) => s.enabled)
