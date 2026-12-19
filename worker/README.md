# 访问日志后端

Cloudflare Worker + D1，给站点记访问日志：每次页面加载记一条（IP、地区、设备、浏览器、页面、来源），
`/admin` 页输口令后可以看统计和明细。

## 为什么单独一个 Worker

站点是 GitHub Pages 纯静态托管，没有能写入的地方。Worker 免费额度（每天 10 万次请求、D1 5GB）
对这个小站绰绰有余，也不用买服务器。

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/visit` | 上报一次访问，无需鉴权 |
| POST | `/api/login` | `{password}` 换令牌，同一 IP 10 分钟内错 5 次会被挡 |
| GET | `/api/overview?days=7` | 概览：今日/区间 PV、UV、每日趋势、设备/浏览器/来源分布、活跃 IP |
| GET | `/api/visits?day=&page=&size=&q=&bots=1` | 访问明细，分页 |
| GET | `/api/mail` | 邮件配置 + 收件人（授权码只返回是否已填） |
| PUT | `/api/mail` | 保存发件邮箱 / 授权码 / SMTP 服务器 / 开关 |
| POST | `/api/mail/recipients` | 添加收件人 `{email}` |
| DELETE | `/api/mail/recipients?email=` | 删除收件人 |
| POST | `/api/mail/test` | 排队一封测试邮件，下次抓取时发出 |
| GET | `/api/mail/feed?key=` | 爬虫拉取配置（含授权码），key 来自看板 |
| POST | `/api/mail/report?key=` | 爬虫回报发送结果，看板显示「上次推送」 |
| GET | `/api/health` | 探活 |

除 `/api/visit`、`/api/login` 外都要带 `Authorization: Bearer <token>`；
`/api/mail/feed` 和 `/api/mail/report` 用 `?key=` 鉴权，key 在看板「邮件推送」里复制。

## 首次部署

```bash
cd worker
npm install
npx wrangler login                    # 浏览器里点 Allow

npx wrangler d1 create zsb-radar      # 输出里的 database_id 填进 wrangler.toml
npm run db:init                       # 建访问日志表
npm run db:mail                       # 建邮件推送表（已部署过的项目补跑这一条）

npx wrangler secret put ADMIN_PASSWORD  # 看板口令
npx wrangler secret put TOKEN_SECRET    # 随便一串长随机字符，签令牌用

npx wrangler deploy                   # 输出 https://zsb-radar-log.<子域>.workers.dev
```

部署完把地址填进 `web/public/config.js` 的 `workerUrl`，重新发布站点即可。

## 注意

- `ALLOWED_ORIGINS` 在 `wrangler.toml` 里，只允许自己的站点域名上报，防止别人拿去刷数据。
- IP 属于个人信息，看板必须靠口令保护；`admin123` 这类弱口令建议尽快换掉，
  改口令后旧令牌不会立即失效（7 天自然过期），着急的话把 `TOKEN_SECRET` 也一起换。
- 统计默认排除爬虫（`device = 'bot'`），明细里勾"含爬虫"才显示。
- 本地调试：`npm run dev` 起本地 Worker，`npm run db:init:local` 建本地库。
