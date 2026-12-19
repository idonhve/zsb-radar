/* 护理专升本雷达 · 前端逻辑
   数据来源：同目录下 data/index.json 与 data/docs/{id}.json（由 crawler 导出）
   没有后端，所有筛选与检索都在浏览器本地完成。 */

const state = {
  index: null,
  docs: [],
  orgs: [],          // [{ org, orgType, count }]
  activeOrgs: new Set(),
  keyword: '',
  onlyNursing: false,
  onlyChange: false,
  onlyAttach: false,
  ownership: new Set(['public', 'private']),
  sort: 'desc',
  page: 1,
  selectedId: null,
}

/** 一页 20 条：再多了列表要一直滚，少了翻页太勤 */
const PAGE_SIZE = 20

const detailCache = new Map()

/* ─── 工具 ─────────────────────────────────────────────── */

const $ = (sel) => document.querySelector(sel)

function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text != null) node.textContent = text
  return node
}

function fmtSize(bytes) {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function fmtTime(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** 只允许 http/https 链接，避免数据里混进 javascript: 之类的协议 */
function safeUrl(url) {
  try {
    const u = new URL(url)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null
  } catch {
    return null
  }
}

/* ─── 访问日志 ─────────────────────────────────────────── */

/** 上报一次访问。没配后端地址就静默跳过，不影响页面使用。 */
function trackVisit() {
  const base = (window.ZSB_CONFIG && window.ZSB_CONFIG.workerUrl) || ''
  if (!base) return

  try {
    fetch(`${base.replace(/\/$/, '')}/api/visit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: location.pathname, referrer: document.referrer }),
      keepalive: true,
    }).catch(() => {})
  } catch {
    /* 统计失败不能影响正常浏览 */
  }
}

/* ─── 启动 ─────────────────────────────────────────────── */

async function boot() {
  trackVisit()

  try {
    const res = await fetch('./data/index.json', { cache: 'no-cache' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    state.index = await res.json()
  } catch (err) {
    $('#doc-list').replaceChildren(el('div', 'empty', `数据加载失败：${err.message}`))
    return
  }

  state.docs = state.index.documents || []
  buildOrgList()
  renderStats()
  renderSources()
  renderList()
  bindControls()
}

function buildOrgList() {
  const map = new Map()
  for (const d of state.docs) {
    const item = map.get(d.org) || { org: d.org, orgType: d.orgType, count: 0 }
    item.count++
    map.set(d.org, item)
  }
  // 省考试院排最前，院校按公告数倒序
  state.orgs = [...map.values()].sort((a, b) => {
    if (a.orgType !== b.orgType) return a.orgType === 'province' ? -1 : 1
    return b.count - a.count
  })
  state.activeOrgs = new Set(state.orgs.map((o) => o.org))
}

function renderStats() {
  const total = state.docs.length
  const colleges = state.orgs.filter((o) => o.orgType === 'college').length
  const attachments = state.docs.reduce((n, d) => n + d.attachments.length, 0)
  const box = $('#stats')
  box.replaceChildren()

  const pairs = [
    ['公告', total],
    ['院校', colleges],
    ['附件', attachments],
    ['更新', fmtTime(state.index.generatedAt).slice(5, 16)],
  ]
  for (const [label, value] of pairs) {
    const span = el('span', null, `${label} `)
    span.appendChild(el('b', null, String(value)))
    box.appendChild(span)
  }
}

function renderSources() {
  const box = $('#source-list')
  box.replaceChildren()

  for (const o of state.orgs) {
    const label = el('label', 'source-item')
    const cb = document.createElement('input')
    cb.type = 'checkbox'
    cb.checked = state.activeOrgs.has(o.org)
    cb.addEventListener('change', () => {
      if (cb.checked) state.activeOrgs.add(o.org)
      else state.activeOrgs.delete(o.org)
      label.classList.toggle('is-on', cb.checked)
      state.page = 1
      renderList()
    })
    label.classList.toggle('is-on', cb.checked)

    label.appendChild(cb)
    label.appendChild(el('span', null, o.org))
    label.appendChild(el('span', 'count', String(o.count)))
    box.appendChild(label)
  }
}

/* ─── 列表 ─────────────────────────────────────────────── */

function filteredDocs() {
  const kw = state.keyword.trim().toLowerCase()

  return state.docs.filter((d) => {
    if (!state.activeOrgs.has(d.org)) return false
    // 省考试院不属于任何办学性质，不受这一项筛选影响
    if (d.ownership && !state.ownership.has(d.ownership)) return false
    if (state.onlyNursing && !d.isNursing) return false
    if (state.onlyChange && d.changeCount === 0) return false
    if (state.onlyAttach && d.attachments.length === 0) return false
    if (kw) {
      const hay = `${d.title} ${d.summary} ${d.org}`.toLowerCase()
      if (!hay.includes(kw)) return false
    }
    return true
  })
}

function renderList() {
  const list = filteredDocs()
  list.sort((a, b) => {
    const av = a.publishedAt || ''
    const bv = b.publishedAt || ''
    return state.sort === 'desc' ? bv.localeCompare(av) : av.localeCompare(bv)
  })

  const total = list.length
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  if (state.page > pages) state.page = pages

  $('#result-count').textContent = `${total} / ${state.docs.length} 条`

  const box = $('#doc-list')
  box.replaceChildren()

  if (total === 0) {
    box.appendChild(el('div', 'empty', '没有符合条件的公告。'))
    renderPager(0, 1)
    return
  }

  const start = (state.page - 1) * PAGE_SIZE
  for (const d of list.slice(start, start + PAGE_SIZE)) {
    const item = document.createElement('button')
    item.type = 'button'
    item.className = 'doc-item'
    if (d.id === state.selectedId) item.classList.add('is-active')
    item.dataset.id = String(d.id)

    const meta = el('div', 'doc-meta')
    meta.appendChild(el('span', 'doc-date', d.publishedAt || '无日期'))
    meta.appendChild(el('span', 'doc-org', d.org))
    item.appendChild(meta)

    item.appendChild(el('div', 'doc-title', d.title))

    const tags = el('div', 'doc-tags')
    if (d.ownership) {
      tags.appendChild(el('span', `tag ${d.ownership}`, d.ownership === 'public' ? '公办' : '民办'))
    }
    if (d.isNursing) tags.appendChild(el('span', 'tag nursing', '护理'))
    if (d.bodySource === 'external') tags.appendChild(el('span', 'tag external', '正文在公众号'))
    if (d.attachments.length) {
      tags.appendChild(el('span', 'tag attach', `附件 ${d.attachments.length}`))
    }
    if (d.changeCount) tags.appendChild(el('span', 'tag change', `变更 ${d.changeCount}`))
    item.appendChild(tags)

    item.addEventListener('click', () => selectDoc(d.id))
    box.appendChild(item)
  }

  renderPager(total, pages)
}

function renderPager(total, pages) {
  const bar = $('#pager')
  bar.hidden = total === 0
  if (total === 0) return

  const start = (state.page - 1) * PAGE_SIZE + 1
  const end = Math.min(state.page * PAGE_SIZE, total)
  $('#pager-info').textContent = `第 ${start}–${end} 条`

  const pos = $('#pager-pos')
  pos.replaceChildren(
    document.createTextNode('第 '),
    el('b', null, String(state.page)),
    document.createTextNode(` / ${pages} 页`),
  )

  $('#page-prev').disabled = state.page <= 1
  $('#page-next').disabled = state.page >= pages
}

function goPage(next) {
  state.page = next
  renderList()
  $('#doc-list').scrollTop = 0
}

/* ─── 详情 ─────────────────────────────────────────────── */

async function selectDoc(id) {
  state.selectedId = id

  document.querySelectorAll('.doc-item').forEach((n) => {
    n.classList.toggle('is-active', Number(n.dataset.id) === id)
  })

  const pane = $('#detail-pane')
  pane.classList.add('is-open')
  pane.replaceChildren(el('div', 'loading', '加载正文…'))

  let doc
  try {
    if (detailCache.has(id)) {
      doc = detailCache.get(id)
    } else {
      const res = await fetch(`./data/docs/${id}.json`, { cache: 'no-cache' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      doc = await res.json()
      detailCache.set(id, doc)
    }
  } catch (err) {
    pane.replaceChildren(el('div', 'empty', `正文加载失败：${err.message}`))
    return
  }

  renderDetail(pane, doc)
}

function renderDetail(pane, doc) {
  pane.replaceChildren()

  const head = el('div', 'detail-head')
  head.appendChild(el('div', 'detail-title', doc.title))

  const meta = el('div', 'detail-meta')
  meta.appendChild(el('span', null, doc.publishedAt || '无日期'))
  meta.appendChild(el('span', null, doc.sourceName || doc.org))
  if (doc.ownership) {
    meta.appendChild(el('span', `own ${doc.ownership}`, doc.ownership === 'public' ? '公办' : '民办'))
  }

  const url = safeUrl(doc.externalUrl || doc.url)
  if (url) {
    const a = el('a', null, '官网原文 ↗')
    a.href = url
    a.target = '_blank'
    a.rel = 'noopener noreferrer'
    meta.appendChild(a)
  }
  head.appendChild(meta)
  pane.appendChild(head)

  if (doc.bodySource === 'external') {
    const box = el('div', 'notice-box')
    box.appendChild(el('div', null, '该公告的正文发布在微信公众号，官网只保留了跳转链接。'))
    box.appendChild(
      el('div', null, '上面的「官网原文」会直接打开公众号文章，正文不在本站镜像。'),
    )
    pane.appendChild(box)
  }

  if (doc.bodyText) {
    pane.appendChild(el('div', 'section-label', '正文'))
    const body = el('div', 'detail-body')
    for (const para of doc.bodyText.split(/\n+/)) {
      const t = para.trim()
      if (t) body.appendChild(el('p', null, t))
    }
    pane.appendChild(body)
  } else if (doc.bodySource !== 'external') {
    pane.appendChild(el('div', 'notice-box', '这条公告没有可抽取的正文，请打开官网原文查看。'))
  }

  if (doc.attachments && doc.attachments.length) {
    pane.appendChild(el('div', 'section-label', `附件 ${doc.attachments.length}`))
    for (const a of doc.attachments) {
      pane.appendChild(renderAttachment(a, doc))
    }
  }

  if (doc.versions && doc.versions.length) {
    pane.appendChild(el('div', 'section-label', '变更记录'))
    const label = { body: '正文被修改', attachment: '附件有更新', both: '正文与附件均有改动' }
    for (const v of doc.versions) {
      pane.appendChild(
        el('div', 'version-item', `${fmtTime(v.capturedAt)} · ${label[v.changeType] || v.changeType}`),
      )
    }
  }
}

function renderAttachment(att, doc) {
  const url = safeUrl(att.remoteUrl)
  const row = document.createElement(url ? 'a' : 'div')
  row.className = 'attach-item'
  if (url) {
    row.href = url
    row.target = '_blank'
    row.rel = 'noopener noreferrer'
  }

  row.appendChild(el('span', 'attach-ext', (att.ext || 'file').toUpperCase()))
  row.appendChild(el('span', 'attach-name', att.name))

  if (att.status === 'ok') {
    row.appendChild(el('span', 'attach-size', fmtSize(att.sizeBytes)))
  } else if (att.status === 'external') {
    row.appendChild(el('span', 'attach-size', '官网下载'))
  } else if (att.status === 'gone') {
    row.appendChild(el('span', 'attach-size', '原件已下线'))
  }

  return row
}

/* ─── 控件绑定 ─────────────────────────────────────────── */

function bindControls() {
  let timer = null
  $('#q').addEventListener('input', (e) => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      state.keyword = e.target.value
      state.page = 1
      renderList()
    }, 160)
  })

  $('#only-nursing').addEventListener('change', (e) => {
    state.onlyNursing = e.target.checked
    state.page = 1
    renderList()
  })
  $('#only-change').addEventListener('change', (e) => {
    state.onlyChange = e.target.checked
    state.page = 1
    renderList()
  })
  $('#only-attach').addEventListener('change', (e) => {
    state.onlyAttach = e.target.checked
    state.page = 1
    renderList()
  })

  for (const input of document.querySelectorAll('#own-filter input')) {
    input.addEventListener('change', () => {
      if (input.checked) state.ownership.add(input.dataset.own)
      else state.ownership.delete(input.dataset.own)
      state.page = 1
      renderList()
    })
  }

  $('#toggle-sort').addEventListener('click', (e) => {
    state.sort = state.sort === 'desc' ? 'asc' : 'desc'
    e.target.textContent = state.sort === 'desc' ? '时间 ↓' : '时间 ↑'
    state.page = 1
    renderList()
  })

  $('#reset-sources').addEventListener('click', () => {
    const allOn = state.activeOrgs.size === state.orgs.length
    state.activeOrgs = new Set(allOn ? [] : state.orgs.map((o) => o.org))
    state.page = 1
    renderSources()
    renderList()
  })

  $('#page-prev').addEventListener('click', () => goPage(state.page - 1))
  $('#page-next').addEventListener('click', () => goPage(state.page + 1))
}

boot()
