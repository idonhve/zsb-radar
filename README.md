# 护理专升本雷达（广东）

监听广东省教育考试院和 10 所护理招生院校官网，把专升本相关的公告抓回来：
自动去重、追踪正文与附件的变更、留档附件，有新增就发邮件，页面纯静态托管。

- 数据只来自官方站点，不抓公众号正文（外链条目会标注「正文在公众号」并给跳转）
- 保留近 3 年历史，变更会生成快照而不是覆盖
- 全链路零成本：GitHub Actions 跑抓取，GitHub Pages / Vercel 托管页面

## 目录结构

```
crawler/    爬虫：抓取 → 过滤 → 去重 → 变更检测 → 附件 → 邮件 → 导出
web/        前端：纯静态 HTML/CSS/JS，无框架、无构建
docs/       产品方案、技术架构、信息源调研
.github/    Actions 定时任务
```

## 本地运行

```bash
cd crawler
npm install
npm run crawl      # 抓一轮（14 个信息源）
npm run export     # 导出静态数据到 web/public/data
```

页面是纯静态的，但浏览器不允许 `file://` 下用 fetch 读 JSON，所以起个本地服务看：

```bash
node scripts/preview.mjs        # 然后打开 http://localhost:5173
```

（换端口：`$env:PORT=8080; node scripts/preview.mjs`）

## 部署

1. 推到 GitHub。建议用 **public 仓库**——Actions 分钟数不计量；私有仓库每月 2000 分钟，
   按 30 分钟一轮估算会超额，需要把 cron 调成 `0 */2 * * *`。
2. Settings → Secrets and variables → Actions，配置 `SMTP_HOST` / `SMTP_PORT` /
   `SMTP_USER` / `SMTP_PASS` / `MAIL_TO`（`MAIL_FROM` 可选），见 [crawler/README.md](crawler/README.md)。
3. Actions → 「抓取与发布」→ Run workflow 手动跑一次。首次运行会自动把已有公告标记为已读，
   不会一次给你发几十封邮件。
4. 页面托管二选一，都指向仓库的 `site` 分支：
   - **GitHub Pages**：Settings → Pages → Source 选 `Deploy from a branch`，分支 `site` / 根目录
   - **Vercel**：New Project 导入仓库，Production Branch 选 `site`，Framework 选 Other，不填构建命令

之后每 30 分钟自动抓一轮，有更新就把静态站点推到 `site` 分支触发重新部署。

> GitHub 会在仓库连续 60 天没有任何提交后停掉定时任务。抓取任务每次都会往 `site` 分支提交，
> 正常跑着就不会触发这条规则；如果站点停更了，记得来 Actions 里看一眼。

## 加一所学校

在 `crawler/src/config/sources.ts` 里加一条配置，`template` 选一个已有的适配器
（`boda` 覆盖大部分院校站，`sudy` 用于公众号外链型，`eea` 是省考试院）。
用 `npm run probe -- <列表页URL>` 确认页面结构，再 `npm run check:sources` 验证。
