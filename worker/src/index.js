/**
 * 访问日志后端：Cloudflare Worker + D1。
 *
 * 接口：
 *   POST /api/visit        上报一次访问（前端页面加载时调用，无需鉴权）
 *   POST /api/login        口令换令牌
 *   GET  /api/overview     统计（需 Bearer 令牌）
 *   GET  /api/visits       访问明细（需 Bearer 令牌）
 *   GET  /api/health       探活
 *
 * 只需要配两个 secret：ADMIN_PASSWORD（看板口令）、TOKEN_SECRET（签发令牌用）。
 */

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000 // 令牌 7 天有效
const LOGIN_FAIL_WINDOW_MS = 10 * 60 * 1000
const LOGIN_FAIL_LIMIT = 5

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const cors = corsHeaders(request, env)

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors })
    }

    try {
      if (url.pathname === '/api/visit' && request.method === 'POST') {
        return await recordVisit(request, env, cors)
      }
      if (url.pathname === '/api/login' && request.method === 'POST') {
        return await login(request, env, cors)
      }
      if (url.pathname === '/api/overview' && request.method === 'GET') {
        return await overview(request, env, cors)
      }
      if (url.pathname === '/api/visits' && request.method === 'GET') {
        return await visits(request, env, cors)
      }
      if (url.pathname === '/api/mail' && request.method === 'GET') {
        return await mailGet(request, env, cors)
      }
      if (url.pathname === '/api/mail' && request.method === 'PUT') {
        return await mailPut(request, env, cors)
      }
      if (url.pathname === '/api/mail/recipients' && request.method === 'POST') {
        return await mailAddRecipient(request, env, cors)
      }
      if (url.pathname === '/api/mail/recipients' && request.method === 'DELETE') {
        return await mailDelRecipient(request, env, cors)
      }
      if (url.pathname === '/api/mail/test' && request.method === 'POST') {
        return await mailRequestTest(request, env, cors)
      }
      if (url.pathname === '/api/mail/feed' && request.method === 'GET') {
        return await mailFeed(request, env, cors)
      }
      if (url.pathname === '/api/mail/report' && request.method === 'POST') {
        return await mailReport(request, env, cors)
      }
      if (url.pathname === '/api/health') {
        return json({ ok: true }, cors)
      }
      return json({ error: '接口不存在' }, cors, 404)
    } catch (err) {
      return json({ error: err && err.message ? err.message : String(err) }, cors, 500)
    }
  },
}

/* ─── 上报 ─────────────────────────────────────────────── */

async function recordVisit(request, env, cors) {
  const body = await request.json().catch(() => ({}))
  const ua = request.headers.get('User-Agent') || ''
  const cf = request.cf || {}
  const ip = request.headers.get('CF-Connecting-IP') || ''

  const now = new Date()
  const { device, os, browser } = parseUA(ua)

  await env.DB.prepare(
    `INSERT INTO visits (ts, day, ip, country, region, city, asn, ua, device, os, browser, path, referrer)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`,
  )
    .bind(
      now.toISOString(),
      shanghaiDay(now),
      ip,
      cf.country || null,
      cf.region || null,
      cf.city || null,
      cf.asn || null,
      ua.slice(0, 500),
      device,
      os,
      browser,
      String(body.path || '/').slice(0, 200),
      String(body.referrer || '').slice(0, 300),
    )
    .run()

  return json({ ok: true }, cors)
}

/* ─── 登录 ─────────────────────────────────────────────── */

async function login(request, env, cors) {
  const body = await request.json().catch(() => ({}))
  const ip = request.headers.get('CF-Connecting-IP') || ''
  const password = String(body.password || '')

  const since = new Date(Date.now() - LOGIN_FAIL_WINDOW_MS).toISOString()
  const fails = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM login_fail WHERE ip = ?1 AND ts > ?2',
  )
    .bind(ip, since)
    .first()

  if (fails && fails.n >= LOGIN_FAIL_LIMIT) {
    return json({ error: '尝试次数太多，过 10 分钟再试' }, cors, 429)
  }

  if (!env.ADMIN_PASSWORD || !timingSafeEqual(password, env.ADMIN_PASSWORD)) {
    await env.DB.prepare('INSERT INTO login_fail (ip, ts) VALUES (?1, ?2)')
      .bind(ip, new Date().toISOString())
      .run()
    return json({ error: '口令不对' }, cors, 401)
  }

  await env.DB.prepare('DELETE FROM login_fail WHERE ip = ?1').bind(ip).run()

  const exp = Date.now() + SESSION_TTL_MS
  const token = `${exp}.${await hmac(secretOf(env), String(exp))}`
  return json({ token, exp }, cors)
}

async function requireAuth(request, env) {
  const header = request.headers.get('Authorization') || ''
  const token = header.replace(/^Bearer\s+/i, '')
  const dot = token.indexOf('.')
  if (dot <= 0) return false

  const exp = Number(token.slice(0, dot))
  if (!Number.isFinite(exp) || exp < Date.now()) return false

  const expect = await hmac(secretOf(env), String(exp))
  return timingSafeEqual(token.slice(dot + 1), expect)
}

/* ─── 统计 ─────────────────────────────────────────────── */

async function overview(request, env, cors) {
  if (!(await requireAuth(request, env))) return json({ error: '未登录或登录已过期' }, cors, 401)

  const url = new URL(request.url)
  const days = Math.min(90, Math.max(1, Number(url.searchParams.get('days')) || 7))
  const today = shanghaiDay(new Date())
  const from = shanghaiDay(new Date(Date.now() - (days - 1) * 86400000))

  const [todayRow, trend, devices, browsers, refs, topIps, totalRow] = await Promise.all([
    env.DB.prepare(
      "SELECT COUNT(*) AS pv, COUNT(DISTINCT ip) AS uv FROM visits WHERE day = ?1 AND device <> 'bot'",
    )
      .bind(today)
      .first(),
    env.DB.prepare(
      `SELECT day, COUNT(*) AS pv, COUNT(DISTINCT ip) AS uv
       FROM visits WHERE day >= ?1 AND device <> 'bot'
       GROUP BY day ORDER BY day`,
    )
      .bind(from)
      .all(),
    env.DB.prepare(
      `SELECT device, COUNT(*) AS n FROM visits WHERE day >= ?1
       GROUP BY device ORDER BY n DESC`,
    )
      .bind(from)
      .all(),
    env.DB.prepare(
      `SELECT browser, COUNT(*) AS n FROM visits
       WHERE day >= ?1 AND device <> 'bot'
       GROUP BY browser ORDER BY n DESC LIMIT 8`,
    )
      .bind(from)
      .all(),
    env.DB.prepare(
      `SELECT CASE WHEN referrer IS NULL OR referrer = '' THEN '直接访问' ELSE referrer END AS ref,
              COUNT(*) AS n
       FROM visits WHERE day >= ?1 AND device <> 'bot'
       GROUP BY ref ORDER BY n DESC LIMIT 8`,
    )
      .bind(from)
      .all(),
    env.DB.prepare(
      `SELECT ip, country, city, COUNT(*) AS n, MAX(ts) AS last_seen, COUNT(DISTINCT day) AS days
       FROM visits WHERE day >= ?1 AND device <> 'bot'
       GROUP BY ip ORDER BY n DESC LIMIT 10`,
    )
      .bind(from)
      .all(),
    env.DB.prepare(
      "SELECT COUNT(*) AS pv, COUNT(DISTINCT ip) AS uv FROM visits WHERE day >= ?1 AND device <> 'bot'",
    )
      .bind(from)
      .first(),
  ])

  return json(
    {
      range: { days, from, to: today },
      today: { pv: todayRow?.pv || 0, uv: todayRow?.uv || 0 },
      total: { pv: totalRow?.pv || 0, uv: totalRow?.uv || 0 },
      trend: trend.results || [],
      devices: devices.results || [],
      browsers: browsers.results || [],
      referrers: refs.results || [],
      topIps: topIps.results || [],
    },
    cors,
  )
}

async function visits(request, env, cors) {
  if (!(await requireAuth(request, env))) return json({ error: '未登录或登录已过期' }, cors, 401)

  const url = new URL(request.url)
  const day = (url.searchParams.get('day') || '').trim()
  const page = Math.max(1, Number(url.searchParams.get('page')) || 1)
  const size = Math.min(200, Math.max(1, Number(url.searchParams.get('size')) || 50))
  const keyword = (url.searchParams.get('q') || '').trim()
  const withBots = url.searchParams.get('bots') === '1'

  const where = []
  const args = []
  if (day) {
    where.push('day = ?')
    args.push(day)
  }
  if (!withBots) where.push("device <> 'bot'")
  if (keyword) {
    where.push('(ip LIKE ? OR ua LIKE ? OR path LIKE ?)')
    args.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`)
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''

  const countRow = await env.DB.prepare(`SELECT COUNT(*) AS n FROM visits ${clause}`)
    .bind(...args)
    .first()

  const rows = await env.DB.prepare(
    `SELECT id, ts, day, ip, country, region, city, asn, device, os, browser, path, referrer, ua
     FROM visits ${clause}
     ORDER BY ts DESC LIMIT ? OFFSET ?`,
  )
    .bind(...args, size, (page - 1) * size)
    .all()

  return json(
    {
      total: countRow?.n || 0,
      page,
      size,
      rows: rows.results || [],
    },
    cors,
  )
}

/* ─── 邮件配置（看板维护，爬虫按 key 拉取） ───────────── */

async function ensureMailRow(env) {
  let row = await env.DB.prepare('SELECT * FROM mail_settings WHERE id = 1').first()
  if (!row) {
    await env.DB.prepare(
      `INSERT INTO mail_settings (id, enabled, host, port, user, pass, from_name, feed_key, updated_at)
       VALUES (1, 0, 'smtp.qq.com', 465, '', '', '护理专升本雷达', ?1, ?2)`,
    )
      .bind(randomHex(24), new Date().toISOString())
      .run()
    row = await env.DB.prepare('SELECT * FROM mail_settings WHERE id = 1').first()
  } else if (!row.feed_key) {
    const key = randomHex(24)
    await env.DB.prepare('UPDATE mail_settings SET feed_key = ?1 WHERE id = 1').bind(key).run()
    row.feed_key = key
  }
  return row
}

async function mailGet(request, env, cors) {
  if (!(await requireAuth(request, env))) return json({ error: '未登录或登录已过期' }, cors, 401)
  const row = await ensureMailRow(env)
  return json(await mailState(env, row), cors)
}

async function mailState(env, row) {
  const recipients = await env.DB.prepare(
    'SELECT email, created_at FROM mail_recipients ORDER BY created_at',
  ).all()

  const list = (recipients.results || []).map((r) => ({ email: r.email, createdAt: r.created_at }))

  // 缺哪一项就明说，否则看板只会显示「没推送过」，用户不知道是配置没存上
  const missing = []
  if (!row.user) missing.push('发件邮箱')
  if (!row.pass) missing.push('授权码')
  if (list.length === 0) missing.push('收件人')

  return {
    enabled: !!row.enabled,
    host: row.host,
    port: row.port,
    user: row.user,
    fromName: row.from_name,
    hasPass: !!row.pass,
    missing,
    feedKey: row.feed_key,
    testRequestedAt: row.test_requested_at,
    lastSentAt: row.last_sent_at,
    lastSentCount: row.last_sent_count,
    lastError: row.last_error,
    updatedAt: row.updated_at,
    recipients: list,
  }
}

async function mailPut(request, env, cors) {
  if (!(await requireAuth(request, env))) return json({ error: '未登录或登录已过期' }, cors, 401)

  const body = await request.json().catch(() => ({}))
  const host = String(body.host || 'smtp.qq.com').trim()
  const port = Number(body.port) || 465
  const user = String(body.user || '').trim()
  const fromName = String(body.fromName || '护理专升本雷达').trim().slice(0, 60)
  const enabled = body.enabled ? 1 : 0
  const pass = typeof body.pass === 'string' ? body.pass.trim() : ''

  if (!host || port < 1 || port > 65535) return json({ error: 'SMTP 服务器或端口不合法' }, cors, 400)
  if (user && !isEmail(user)) return json({ error: '发件邮箱格式不对' }, cors, 400)

  const row = await ensureMailRow(env)
  const now = new Date().toISOString()

  // 授权码留空表示「不修改」，避免每次保存都要重新粘贴
  const nextPass = body.clearPass ? '' : pass || row.pass
  await env.DB.prepare(
    `UPDATE mail_settings
     SET enabled = ?1, host = ?2, port = ?3, user = ?4, pass = ?5, from_name = ?6,
         updated_at = ?7, last_error = NULL
     WHERE id = 1`,
  )
    .bind(enabled, host, port, user, nextPass, fromName, now)
    .run()

  return json(await mailState(env, await ensureMailRow(env)), cors)
}

async function mailAddRecipient(request, env, cors) {
  if (!(await requireAuth(request, env))) return json({ error: '未登录或登录已过期' }, cors, 401)

  const body = await request.json().catch(() => ({}))
  const email = String(body.email || '').trim().toLowerCase()
  if (!isEmail(email)) return json({ error: '邮箱格式不对' }, cors, 400)

  const row = await ensureMailRow(env)
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM mail_recipients').first()
  if (count && count.n >= 20) return json({ error: '收件人最多 20 个' }, cors, 400)

  await env.DB.prepare(
    'INSERT OR IGNORE INTO mail_recipients (email, created_at) VALUES (?1, ?2)',
  )
    .bind(email, new Date().toISOString())
    .run()

  return json(await mailState(env, row), cors)
}

async function mailDelRecipient(request, env, cors) {
  if (!(await requireAuth(request, env))) return json({ error: '未登录或登录已过期' }, cors, 401)

  const url = new URL(request.url)
  const email = String(url.searchParams.get('email') || '').trim().toLowerCase()
  if (!email) return json({ error: '缺少 email' }, cors, 400)

  await env.DB.prepare('DELETE FROM mail_recipients WHERE email = ?1').bind(email).run()
  const row = await ensureMailRow(env)
  return json(await mailState(env, row), cors)
}

async function mailRequestTest(request, env, cors) {
  if (!(await requireAuth(request, env))) return json({ error: '未登录或登录已过期' }, cors, 401)

  await ensureMailRow(env)
  const now = new Date().toISOString()
  // 顺手清掉上次的失败信息，否则前端轮询会把旧错误当成这次的结果
  await env.DB.prepare(
    'UPDATE mail_settings SET test_requested_at = ?1, last_error = NULL WHERE id = 1',
  )
    .bind(now)
    .run()

  const dispatched = await dispatchNotify(env)
  return json({ ok: true, queuedAt: now, dispatched }, cors)
}

/**
 * 立刻触发云端发信任务，不用等 30 分钟一次的定时抓取。
 * 没配 GH_TOKEN / GH_REPO 时返回 false，前端会退回「已排队」的说法。
 */
async function dispatchNotify(env) {
  const token = env.GH_TOKEN || ''
  const repo = env.GH_REPO || ''
  if (!token || !repo) return false

  try {
    const res = await fetch(
      `https://api.github.com/repos/${repo}/actions/workflows/notify.yml/dispatches`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'zsb-radar-worker',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ref: 'main' }),
      },
    )
    return res.ok
  } catch {
    return false
  }
}

/** 爬虫用：带 key 才能读到授权码和收件人 */
async function mailFeed(request, env, cors) {
  const url = new URL(request.url)
  const key = url.searchParams.get('key') || ''
  const row = await env.DB.prepare('SELECT * FROM mail_settings WHERE id = 1').first()

  if (!row || !row.feed_key) {
    return json({ error: '邮件配置还没初始化，先打开看板保存一次' }, cors, 503)
  }
  if (!timingSafeEqual(key, row.feed_key)) return json({ error: 'key 不对' }, cors, 401)

  const recipients = await env.DB.prepare(
    'SELECT email FROM mail_recipients ORDER BY created_at',
  ).all()

  const to = (recipients.results || []).map((r) => r.email)
  const missing = []
  if (!row.user) missing.push('发件邮箱')
  if (!row.pass) missing.push('授权码')
  if (to.length === 0) missing.push('收件人')

  return json(
    {
      enabled: !!row.enabled,
      host: row.host,
      port: row.port,
      user: row.user,
      pass: row.pass,
      fromName: row.from_name,
      testRequestedAt: row.test_requested_at,
      missing,
      recipients: to,
    },
    cors,
  )
}

/** 爬虫发完信回报结果，看板据此显示「上次推送」 */
async function mailReport(request, env, cors) {
  const url = new URL(request.url)
  const key = url.searchParams.get('key') || ''
  const row = await env.DB.prepare('SELECT * FROM mail_settings WHERE id = 1').first()

  if (!row || !row.feed_key || !timingSafeEqual(key, row.feed_key)) {
    return json({ error: 'key 不对' }, cors, 401)
  }

  const body = await request.json().catch(() => ({}))
  const error = body.error ? String(body.error).slice(0, 300) : ''
  const count = Number(body.count) || 0

  if (error) {
    // 失败的测试也要清掉排队标记，否则每轮抓取都会重发同一封
    await env.DB.prepare(
      `UPDATE mail_settings
       SET last_error = ?1,
           test_requested_at = CASE WHEN ?2 = 1 THEN NULL ELSE test_requested_at END
       WHERE id = 1`,
    )
      .bind(error, body.test ? 1 : 0)
      .run()
  } else {
    await env.DB.prepare(
      `UPDATE mail_settings
       SET last_sent_at = ?1, last_sent_count = ?2, last_error = NULL,
           test_requested_at = CASE WHEN ?3 = 1 THEN NULL ELSE test_requested_at END
       WHERE id = 1`,
    )
      .bind(String(body.sentAt || new Date().toISOString()), count, body.test ? 1 : 0)
      .run()
  }

  return json({ ok: true }, cors)
}

function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)
}

function randomHex(bytes) {
  const buf = new Uint8Array(bytes)
  crypto.getRandomValues(buf)
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('')
}

/* ─── 工具 ─────────────────────────────────────────────── */

function json(data, cors, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...cors,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || ''
  const allowed = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const ok = allowed.includes('*') || allowed.includes(origin)

  return {
    'Access-Control-Allow-Origin': ok ? origin : allowed[0] || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
}

function secretOf(env) {
  return env.TOKEN_SECRET || env.ADMIN_PASSWORD || ''
}

function shanghaiDay(date) {
  return date.toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' })
}

/** 逐字符比较，长度不同也走完全程，避免按耗时猜口令 */
function timingSafeEqual(a, b) {
  const sa = String(a)
  const sb = String(b)
  let diff = sa.length ^ sb.length
  const len = Math.max(sa.length, sb.length)
  for (let i = 0; i < len; i++) {
    diff |= (sa.charCodeAt(i) || 0) ^ (sb.charCodeAt(i) || 0)
  }
  return diff === 0
}

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data))
  return btoa(String.fromCharCode(...new Uint8Array(sig)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

/** 按 UA 判设备和浏览器。微信/QQ 这类内置浏览器先判，否则会被算成 Chrome */
function parseUA(ua) {
  const bot = /bot|crawler|spider|slurp|bingpreview|headless|curl|wget|python-requests|go-http-client/i.test(ua)

  let device = 'desktop'
  if (bot) device = 'bot'
  else if (/ipad|tablet|playbook|silk/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua))) device = 'tablet'
  else if (/mobile|iphone|ipod|android|blackberry|windows phone/i.test(ua)) device = 'mobile'

  let os = 'Other'
  if (/windows nt 10/i.test(ua)) os = 'Windows 10/11'
  else if (/windows nt 6\.3/i.test(ua)) os = 'Windows 8.1'
  else if (/windows/i.test(ua)) os = 'Windows'
  else if (/iphone|ipad|ipod/i.test(ua)) os = 'iOS'
  else if (/mac os x/i.test(ua)) os = 'macOS'
  else if (/android/i.test(ua)) os = 'Android'
  else if (/linux/i.test(ua)) os = 'Linux'

  let browser = 'Other'
  if (/micromessenger/i.test(ua)) browser = '微信'
  else if (/qqbrowser|mqqbrowser/i.test(ua)) browser = 'QQ 浏览器'
  else if (/ucbrowser/i.test(ua)) browser = 'UC'
  else if (/edg\//i.test(ua)) browser = 'Edge'
  else if (/opr\/|opera/i.test(ua)) browser = 'Opera'
  else if (/firefox/i.test(ua)) browser = 'Firefox'
  else if (/chrome|crios/i.test(ua)) browser = 'Chrome'
  else if (/safari/i.test(ua)) browser = 'Safari'

  return { device, os, browser }
}
