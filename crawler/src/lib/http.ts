const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

/** 同域最小请求间隔，避免给政府站点造成压力 */
const MIN_INTERVAL_MS = 1500
const lastHit = new Map<string, number>()

function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

async function throttle(url: string): Promise<void> {
  const host = hostOf(url)
  const prev = lastHit.get(host) ?? 0
  const wait = MIN_INTERVAL_MS - (Date.now() - prev)
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
  lastHit.set(host, Date.now())
}

function decode(buffer: Buffer, contentType: string | null): string {
  const fromHeader = contentType?.match(/charset=([\w-]+)/i)?.[1]
  const head = buffer.subarray(0, 2048).toString('latin1')
  const fromMeta = head.match(/charset=["']?([\w-]+)/i)?.[1]
  const charset = (fromHeader ?? fromMeta ?? 'utf-8').toLowerCase()

  if (charset === 'gbk' || charset === 'gb2312' || charset === 'gb18030') {
    return new TextDecoder('gbk').decode(buffer)
  }
  return new TextDecoder('utf-8').decode(buffer)
}

export interface FetchOptions {
  referer?: string
  timeoutMs?: number
  retries?: number
  accept?: string
}

/** 带状态码的失败，方便调用方区分「文件被删了」和「网络抽风」 */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    url: string,
  ) {
    super(`HTTP ${status} ${url}`)
    this.name = 'HttpError'
  }
}

export interface RawResponse {
  buffer: Buffer
  contentType: string | null
  finalUrl: string
}

export async function fetchRaw(url: string, opts: FetchOptions = {}): Promise<RawResponse> {
  const { referer, timeoutMs = 30_000, retries = 3, accept = 'text/html,*/*' } = opts

  let lastError: unknown
  for (let attempt = 1; attempt <= retries; attempt++) {
    await throttle(url)
    try {
      const headers: Record<string, string> = {
        'User-Agent': USER_AGENT,
        Accept: accept,
        'Accept-Language': 'zh-CN,zh;q=0.9',
      }
      if (referer) headers.Referer = referer

      const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) })
      if (!res.ok) {
        // 4xx 是确定性失败（文件被删、路径写错），重试只会拖慢整轮抓取
        if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
          throw new HttpError(res.status, url)
        }
        throw new Error(`HTTP ${res.status} ${url}`)
      }

      const buffer = Buffer.from(await res.arrayBuffer())
      return {
        buffer,
        contentType: res.headers.get('content-type'),
        finalUrl: res.url || url,
      }
    } catch (err) {
      if (err instanceof HttpError) throw err
      lastError = err
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, attempt * 1200))
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}

export async function fetchText(url: string, opts: FetchOptions = {}): Promise<string> {
  const { buffer, contentType } = await fetchRaw(url, opts)
  return decode(buffer, contentType)
}

export async function fetchBuffer(url: string, opts: FetchOptions = {}): Promise<Buffer> {
  const { buffer } = await fetchRaw(url, { ...opts, accept: '*/*' })
  return buffer
}
