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

## 换台电脑抓（一键抓取）

GitHub 的服务器在境外，广东医科大、肇庆医学院、湛江科技、广科职大这几个站从美国机房
访问不通，只能靠国内网络补。所以除了云端定时任务，还留了一个本地入口：
**任何一台装了 Node 22+ 的电脑，双击 `一键抓取.bat` 就能抓一轮并更新线上站点。**

```
第一次在这台电脑上：
  git clone https://github.com/idonhve/zsb-radar.git
  （装 Node 22+ 和 git，装完重开一个窗口）

之后：
  双击 一键抓取.bat
```

它会依次做：同步共享数据库 → 抓取 → 下载附件 → 导出 → 推 `site` 分支 → 回写 `state` 分支。
跑完自动打开线上地址，GitHub Pages 大约 30 秒到 1 分钟后生效。

- **第一次运行会要一次 GitHub token**（生成页：Settings → Developer settings → Personal
  access tokens → Fine-grained，给这个仓库 `Contents: Read and write`）。token 存在
  `.local/github-token`，已进 `.gitignore`，只留在这台机器上；装了 `gh` 并登录过的机器会直接复用。
- **历史数据不会丢**：数据库存在仓库的 `state` 分支里，云端和本地共用同一份。
  换电脑抓不会重复收录，也不会把别人抓到的新公告覆盖掉（检测到远端刚被推过就跳过本次回写）。
- 只想本地看看不发布：命令行跑 `powershell -File scripts\local-run.ps1 -NoPush`。
- 新电脑第一次、或者发现漏抓：跑 `powershell -File scripts\local-run.ps1 -Full`，
  会把每个栏目的历史公告翻到底，慢一些。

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
