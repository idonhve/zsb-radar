/* 访问日志看板：口令登录后拉统计与明细。
   令牌存在 localStorage，7 天有效；后端返回 401 就退回登录页。 */

const TOKEN_KEY = 'zsb_admin_token'
const PAGE_SIZE = 50

const state = {
  token: localStorage.getItem(TOKEN_KEY) || '',
  days: 7,
  page: 1,
  total: 0,
}

const $ = (sel) => document.querySelector(sel)

function el(tag, cls, text) {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text != null) node.textContent = text
  return node
}

function apiBase() {
  const url = (window.ZSB_CONFIG && window.ZSB_CONFIG.workerUrl) || ''
  return url.replace(/\/$/, '')
}

async function api(path, options = {}) {
  const res = await fetch(apiBase() + path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
      ...(options.headers || {}),
    },
  })

  const data = await res.json().catch(() => ({}))
  if (res.status === 401) {
    logout()
    throw new Error(data.error || '登录已过期，请重新输入口令')
  }
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return data
}

function fmtTime(iso) {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' })
}

function fmtRegion(row) {
  const parts = [row.country, row.region, row.city].filter(Boolean)
  return parts.length ? parts.join(' · ') : '—'
}

function shortReferrer(ref) {
  if (!ref) return '直接访问'
  try {
    return new URL(ref).hostname || ref
  } catch {
    return ref.slice(0, 40)
  }
}

/* ─── 视图切换 ─────────────────────────────────────────── */

function showLogin(message) {
  $('#login-view').hidden = false
  $('#dash-view').hidden = true
  $('#top-stats').replaceChildren()
  if (message) {
    const msg = $('#login-msg')
    msg.textContent = message
    msg.classList.add('err')
  }
}

function showDash() {
  $('#login-view').hidden = true
  $('#dash-view').hidden = false
}

function logout() {
  state.token = ''
  localStorage.removeItem(TOKEN_KEY)
  showLogin('已退出登录。')
}

/* ─── 概览 ─────────────────────────────────────────────── */

function renderCards(data) {
  const box = $('#cards')
  box.replaceChildren()

  const items = [
    ['今日访问', data.today.pv, '次'],
    ['今日访客', data.today.uv, '人'],
    [`近 ${data.range.days} 天访问`, data.total.pv, '次'],
    [`近 ${data.range.days} 天访客`, data.total.uv, '人'],
  ]

  for (const [label, value, unit] of items) {
    const card = el('div', 'card')
    card.appendChild(el('div', 'k', label))
    const v = el('div', 'v', String(value))
    v.appendChild(el('small', null, unit))
    card.appendChild(v)
    box.appendChild(card)
  }
}

function renderTrend(rows) {
  const box = $('#trend')
  box.replaceChildren()

  if (!rows.length) {
    box.appendChild(el('div', 'muted', '这段时间还没有访问。'))
    return
  }

  const max = Math.max(...rows.map((r) => r.pv), 1)
  for (const row of rows) {
    const line = el('div', 'bar-row')
    line.appendChild(el('span', 'bar-day', row.day.slice(5)))
    const track = el('div', 'bar-track')
    const fill = el('div', 'bar-fill')
    fill.style.width = `${Math.max(2, (row.pv / max) * 100)}%`
    track.appendChild(fill)
    line.appendChild(track)
    const val = el('span', 'bar-val')
    val.appendChild(el('b', null, String(row.pv)))
    val.appendChild(document.createTextNode(` 次 / ${row.uv} 人`))
    line.appendChild(val)
    box.appendChild(line)
  }
}

function renderDistTable(target, rows, labelOf) {
  const box = $(target)
  box.replaceChildren()

  if (!rows.length) {
    box.appendChild(el('div', 'muted', '暂无数据'))
    return
  }

  const table = el('table', 'tbl')
  const head = el('tr')
  head.appendChild(el('th', null, labelOf.header))
  head.appendChild(el('th', 'num', '次数'))
  table.appendChild(head)

  const total = rows.reduce((n, r) => n + r.n, 0)
  for (const row of rows) {
    const tr = el('tr')
    tr.appendChild(el('td', null, labelOf.value(row)))
    const n = el('td', 'num', String(row.n))
    if (total) n.appendChild(el('span', 'muted', ` ${Math.round((row.n / total) * 100)}%`))
    tr.appendChild(n)
    table.appendChild(tr)
  }
  box.appendChild(table)
}

function renderTopIps(rows) {
  const box = $('#top-ips')
  box.replaceChildren()

  if (!rows.length) {
    box.appendChild(el('div', 'muted', '暂无数据'))
    return
  }

  const table = el('table', 'tbl')
  const head = el('tr')
  for (const h of ['IP', '地区', '次数', '活跃天', '最近']) head.appendChild(el('th', null, h))
  table.appendChild(head)

  for (const row of rows) {
    const tr = el('tr')
    tr.appendChild(el('td', 'ip', row.ip))
    tr.appendChild(el('td', null, fmtRegion(row)))
    tr.appendChild(el('td', 'num', String(row.n)))
    tr.appendChild(el('td', 'num', String(row.days)))
    tr.appendChild(el('td', 'muted', fmtTime(row.last_seen).slice(5, 16)))
    table.appendChild(tr)
  }
  box.appendChild(table)
}

async function loadOverview() {
  const data = await api(`/api/overview?days=${state.days}`)
  renderCards(data)
  renderTrend(data.trend)
  renderDistTable('#devices', data.devices, {
    header: '设备',
    value: (r) => r.device,
  })
  renderDistTable('#browsers', data.browsers, {
    header: '浏览器',
    value: (r) => r.browser,
  })
  renderDistTable('#referrers', data.referrers, {
    header: '来源',
    value: (r) => shortReferrer(r.ref),
  })
  renderTopIps(data.topIps)

  const box = $('#top-stats')
  box.replaceChildren()
  const span = el('span', null, '统计区间 ')
  span.appendChild(el('b', null, `${data.range.from} ~ ${data.range.to}`))
  box.appendChild(span)
}

/* ─── 明细 ─────────────────────────────────────────────── */

function renderVisits(data) {
  const box = $('#visits')
  box.replaceChildren()

  if (!data.rows.length) {
    box.appendChild(el('div', 'muted', '没有符合条件的记录。'))
    $('#visit-pager').hidden = true
    return
  }

  const table = el('table', 'tbl')
  const head = el('tr')
  for (const h of ['时间', 'IP', '地区', '设备', '浏览器', '页面', '来源']) {
    head.appendChild(el('th', null, h))
  }
  table.appendChild(head)

  for (const row of data.rows) {
    const tr = el('tr')
    tr.appendChild(el('td', 'muted', fmtTime(row.ts)))
    tr.appendChild(el('td', 'ip', row.ip))
    tr.appendChild(el('td', null, fmtRegion(row)))
    tr.appendChild(el('td', null, row.device === 'bot' ? '爬虫' : row.device))
    tr.appendChild(el('td', null, row.browser))
    tr.appendChild(el('td', 'muted', row.path || '/'))
    tr.appendChild(el('td', 'muted', shortReferrer(row.referrer)))
    table.appendChild(tr)
  }
  box.appendChild(table)

  const pages = Math.max(1, Math.ceil(data.total / data.size))
  $('#visit-pager').hidden = false
  $('#visit-info').textContent = `共 ${data.total} 条`
  $('#visit-pos').replaceChildren(
    document.createTextNode('第 '),
    el('b', null, String(data.page)),
    document.createTextNode(` / ${pages} 页`),
  )
  $('#visit-prev').disabled = data.page <= 1
  $('#visit-next').disabled = data.page >= pages
  state.total = pages
}

async function loadVisits() {
  const params = new URLSearchParams({
    page: String(state.page),
    size: String(PAGE_SIZE),
  })
  const day = $('#visit-day').value
  const q = $('#visit-q').value.trim()
  if (day) params.set('day', day)
  if (q) params.set('q', q)
  if ($('#with-bots').checked) params.set('bots', '1')

  renderVisits(await api(`/api/visits?${params.toString()}`))
}

/* ─── 邮件推送 ─────────────────────────────────────────── */

let mailData = null
let mailMsgTimer = null

function flashMail(text, isErr) {
  const msg = $('#mail-msg')
  msg.textContent = text
  msg.classList.toggle('err', !!isErr)
  clearTimeout(mailMsgTimer)
  mailMsgTimer = setTimeout(() => {
    msg.textContent = ''
    msg.classList.remove('err')
  }, 6000)
}

/** 点了测试邮件后轮询发送结果。立刻触发时 10 秒一问，排队时 30 秒一问 */
let mailPollTimer = null
function pollMailResult(before, fast) {
  clearInterval(mailPollTimer)
  const step = fast ? 10_000 : 30_000
  const maxTries = fast ? 18 : 10
  let tries = 0
  mailPollTimer = setInterval(async () => {
    tries++
    try {
      const data = await api('/api/mail')
      renderMail(data)
      const settled = data.lastError || data.lastSentAt !== (before && before.lastSentAt)
      if (settled || tries >= maxTries) {
        clearInterval(mailPollTimer)
        if (data.lastError) flashMail(`发送失败：${data.lastError}`, true)
        else if (settled) flashMail('测试邮件已发出，去收件箱看看')
        else flashMail('还没等到结果，过一会儿刷新看板再看一眼')
      }
    } catch {
      clearInterval(mailPollTimer)
    }
  }, step)
}

function renderMail(data) {
  mailData = data

  $('#mail-enabled').checked = !!data.enabled
  $('#mail-user').value = data.user || ''
  $('#mail-pass').value = ''
  $('#mail-pass').placeholder = data.hasPass ? '已保存，留空不修改' : 'QQ 邮箱授权码'
  $('#mail-host').value = data.host || 'smtp.qq.com'
  $('#mail-port').value = data.port || 465
  $('#mail-from-name').value = data.fromName || ''

  const status = $('#mail-status')
  status.classList.remove('err')
  const missing = data.missing || []
  if (data.lastError) {
    status.textContent = `上次发送失败：${data.lastError}`
    status.classList.add('err')
  } else if (missing.length) {
    status.textContent = `还缺：${missing.join('、')}`
    status.classList.add('err')
  } else if (data.testRequestedAt) {
    status.textContent = '测试邮件已排队，云端下一次抓取时发出（约 30 分钟内）'
  } else if (data.lastSentAt) {
    const when = fmtTime(data.lastSentAt).slice(5, 16)
    status.textContent = data.lastSentCount
      ? `上次推送 ${when} · ${data.lastSentCount} 条`
      : `上次测试邮件 ${when} 已发出`
  } else {
    status.textContent = '还没推送过'
  }

  $('#mail-key').textContent = data.feedKey || '—'
  renderRecipients(data.recipients || [])
}

function renderRecipients(rows) {
  const box = $('#mail-recipients')
  box.replaceChildren()

  if (!rows.length) {
    box.appendChild(el('div', 'muted', '还没有收件人，添加一个邮箱后才会发信。'))
    return
  }

  const list = el('div', 'recip-list')
  for (const row of rows) {
    const line = el('div', 'recip-row')
    line.appendChild(el('span', null, row.email))

    const del = el('button', 'link-btn', '删除')
    del.type = 'button'
    del.addEventListener('click', async () => {
      try {
        renderMail(
          await api(`/api/mail/recipients?email=${encodeURIComponent(row.email)}`, {
            method: 'DELETE',
          }),
        )
        flashMail('已删除')
      } catch (err) {
        flashMail(err.message, true)
      }
    })
    line.appendChild(del)
    list.appendChild(line)
  }
  box.appendChild(list)
}

async function loadMail() {
  renderMail(await api('/api/mail'))
}

async function saveMail() {
  const data = await api('/api/mail', {
    method: 'PUT',
    body: JSON.stringify({
      enabled: $('#mail-enabled').checked,
      host: $('#mail-host').value.trim(),
      port: Number($('#mail-port').value) || 465,
      user: $('#mail-user').value.trim(),
      pass: $('#mail-pass').value,
      fromName: $('#mail-from-name').value.trim(),
    }),
  })
  renderMail(data)
}

async function addRecipient() {
  const email = $('#mail-new').value.trim()
  if (!email) return
  const data = await api('/api/mail/recipients', {
    method: 'POST',
    body: JSON.stringify({ email }),
  })
  $('#mail-new').value = ''
  renderMail(data)
}

/* ─── 事件 ─────────────────────────────────────────────── */

function bind() {
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    const password = $('#password').value
    if (!password) return

    const msg = $('#login-msg')
    msg.classList.remove('err')
    msg.textContent = '验证中…'

    try {
      const data = await api('/api/login', {
        method: 'POST',
        body: JSON.stringify({ password }),
      })
      state.token = data.token
      localStorage.setItem(TOKEN_KEY, data.token)
      $('#password').value = ''
      msg.textContent = ''
      showDash()
      await refreshAll()
    } catch (err) {
      msg.classList.add('err')
      msg.textContent = err.message
    }
  })

  for (const btn of document.querySelectorAll('.range-btns .page-btn')) {
    btn.addEventListener('click', async () => {
      state.days = Number(btn.dataset.days)
      for (const b of document.querySelectorAll('.range-btns .page-btn')) {
        b.classList.toggle('is-on', b === btn)
      }
      try {
        await loadOverview()
      } catch (err) {
        $('#top-stats').textContent = err.message
      }
    })
  }

  $('#logout').addEventListener('click', logout)
  $('#refresh').addEventListener('click', () => refreshAll().catch(() => {}))

  $('#mail-save').addEventListener('click', async () => {
    try {
      await saveMail()
      flashMail('已保存')
    } catch (err) {
      flashMail(err.message, true)
    }
  })

  $('#mail-test').addEventListener('click', async () => {
    try {
      // 先把当前填的内容存下来，避免用户只点了「发送测试邮件」却没点「保存」
      await saveMail()
      const missing = (mailData && mailData.missing) || []
      if (missing.length) throw new Error(`还缺：${missing.join('、')}`)

      const before = mailData
      const res = await api('/api/mail/test', { method: 'POST' })
      if (res.dispatched) {
        flashMail('已触发云端发送，约 1 分钟到，稍等…')
        pollMailResult(before, true)
      } else {
        flashMail('已排队，云端下一次抓取（约 30 分钟内）会发出测试邮件')
        pollMailResult(before, false)
      }
    } catch (err) {
      flashMail(err.message, true)
    }
  })

  const submitRecipient = () => addRecipient().catch((err) => flashMail(err.message, true))
  $('#mail-add').addEventListener('click', submitRecipient)
  $('#mail-new').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    submitRecipient()
  })

  $('#mail-copy').addEventListener('click', async () => {
    const key = mailData && mailData.feedKey
    if (!key) return
    try {
      await navigator.clipboard.writeText(key)
      flashMail('已复制')
    } catch {
      flashMail('复制失败，手动选中复制即可', true)
    }
  })

  $('#visit-day').addEventListener('change', () => {
    state.page = 1
    loadVisits().catch(() => {})
  })
  $('#with-bots').addEventListener('change', () => {
    state.page = 1
    loadVisits().catch(() => {})
  })

  let timer = null
  $('#visit-q').addEventListener('input', () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      state.page = 1
      loadVisits().catch(() => {})
    }, 200)
  })

  $('#visit-prev').addEventListener('click', () => {
    if (state.page > 1) {
      state.page--
      loadVisits().catch(() => {})
    }
  })
  $('#visit-next').addEventListener('click', () => {
    if (state.page < state.total) {
      state.page++
      loadVisits().catch(() => {})
    }
  })
}

async function refreshAll() {
  await Promise.all([loadOverview(), loadVisits()])
  // 邮件配置加载失败不该让整个看板报错，只在邮件区提示
  await loadMail().catch((err) => flashMail(err.message, true))
}

function init() {
  bind()

  if (!apiBase()) {
    showLogin('还没配置后端地址：先部署 worker，再把地址填进 config.js。')
    return
  }

  if (state.token) {
    showDash()
    refreshAll().catch((err) => {
      showLogin(err.message)
    })
  }
}

init()
