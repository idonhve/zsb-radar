# 爬虫

Node 22 + TypeScript，用 `node:sqlite` 存本地库，不需要额外的数据库服务。

## 命令

| 命令 | 作用 |
| --- | --- |
| `npm run crawl` | 增量抓取全部信息源（每个源翻 2 页列表，只重抓过期详情） |
| `npm run crawl -- <sourceCode>` | 只抓一个源，如 `npm run crawl -- eea-ptgk` |
| `npm run backfill -- <sourceCode> [页数]` | 全量回补历史，不填页数则一直翻到底 |
| `npm run attachments` | 下载待处理附件（`--dry-run` 只演练，`--limit=50` 限量，`--retry-failed` 把失败的重排） |
| `npm run notify` | 推送未发过的新公告与变更（`--preview` 只预览、`--seed` 全部标记已读） |
| `npm run export` | 导出静态 JSON 到 `../web/public/data` |
| `npm run db:checkpoint` | 把 WAL 合并回 `data/zsb.db`，复制/共享数据库前跑一次 |
| `npm run prune` | 按当前过滤规则列出应清理的历史条目（`--apply` 执行删除） |
| `npm run check:sources` | 逐个探活信息源，检查列表解析是否正常 |
| `npm run inspect -- 30` | 查看最近 30 条入库结果（`--body` 带正文、`--att` 只看附件） |
| `npm run probe -- <url>` | 打印页面结构，用于给新站点定选择器 |
| `npm run test:change` | 篡改一条公告的 hash，验证变更检测链路 |
| `npm run typecheck` | 类型检查 |

> Windows PowerShell 5 会把 `--` 吞掉，带参数的脚本要写成 `npm run inspect --% --att`
> 或者直接 `npx tsx src/inspect.ts --att`。Linux / macOS / CI 里不受影响。

## 邮件推送

配置放在看板 `/admin` 的「邮件推送」里：QQ 邮箱、授权码、收件人都在网页上维护，
存在 Cloudflare D1，云端 Actions 和本地脚本读同一份。

云端需要在仓库 Actions secret 里加一个 `ZSB_MAIL_KEY`，值就是看板里显示的那串 key：

```bash
gh secret set ZSB_MAIL_KEY --repo idonhve/zsb-radar   # 粘贴看板里的 key
```

本地想手动发信时，临时用环境变量：

```bash
ZSB_MAIL_KEY=看板里的key npm run notify
```

QQ 邮箱要在网页端「设置 → 账户」里开启「POP3/SMTP 服务」，生成授权码（不是登录密码）。
没有 `ZSB_MAIL_KEY` 时会回退到 `SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / MAIL_TO` 环境变量。

邮件内容只有「学校 · 更新日期」，点学校名打开官网原文，底部带雷达入口。
看板里点「发送测试邮件」会排一封测试信，下一次抓取时发出。

`notify_log` 保证同一条公告、同一次变更只推一次。首次部署务必先跑 `npm run notify -- --seed`，
否则库里攒的历史公告会一次性全发出去（Actions 里的首次运行会自动处理）。

## 抓取策略

- **过滤**：先排除后收录。省考试院栏目里九成是普通高考内容，只认标题含「专升本 / 专插本」的；
  院校站认「专升本 / 专插本 / 校考」；个别整栏只放专升本的源不过滤（`keywordInclude: []`）。
- **去重**：三层。URL 哈希拦同一链接；`dedupe_key`（归一化标题 + 发布日期）拦省考试院多栏目
  同文；正文哈希与附件指纹拦内容变更。
- **增量**：列表每轮都翻，详情只在 `detail_checked_at` 超过 `recheckDays` 时重抓，省请求。
- **附件**：直链直接镜像，按 sha256 内容寻址去重。四种终态：`ok` 已镜像、
  `external` 站点开了图形验证码只能去官网下载、`gone` 原件已被站点删除（404 / 域名停用）、
  `failed` 真正的下载故障。前三种都算正常，`failed` 才需要看。
- **限速**：同一域名请求间隔由 `lib/http.ts` 控制，失败自动重试。
- **办学性质**：公办 / 民办只认 `src/config/schools.ts` 里的院校名单，抓取时按校名写回
  `documents.ownership`，历史公告也会在每轮抓取时跟着更新。新增院校时把校名加到
  `PUBLIC_COLLEGES` 或 `PRIVATE_COLLEGES` 即可；漏登记的院校抓取时会打警告。

## 适配器

| 模板 | 覆盖站点 |
| --- | --- |
| `eea` | 广东省教育考试院（NFCMS） |
| `boda` | 广东医科大、深职大、肇庆医学院、湛江科技、广州新华、广州南方 |
| `sudy` | 珠海科技学院（正文多为公众号外链） |
| `gkd` / `huali` / `gzhs` | 广州科技职业技术大学、广州华立学院、广州华商学院 |

新站点先 `npm run probe -- <URL>` 看列表容器与正文选择器，能套现有模板就只加配置，
否则在 `src/adapters/` 下新建一个实现 `Adapter` 接口，再到 `adapters/index.ts` 注册。
