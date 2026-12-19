-- 访问日志。每次页面加载记一条，device 为 bot 的是爬虫，统计时默认排除。
CREATE TABLE IF NOT EXISTS visits (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  ts        TEXT    NOT NULL,           -- ISO8601（UTC）
  day       TEXT    NOT NULL,           -- 北京时间日期 YYYY-MM-DD，聚合用
  ip        TEXT    NOT NULL,
  country   TEXT,
  region    TEXT,
  city      TEXT,
  asn       INTEGER,
  ua        TEXT,
  device    TEXT,                       -- desktop / mobile / tablet / bot
  os        TEXT,
  browser   TEXT,
  path      TEXT,
  referrer  TEXT
);

CREATE INDEX IF NOT EXISTS idx_visits_day ON visits (day);
CREATE INDEX IF NOT EXISTS idx_visits_ip  ON visits (ip);

-- 登录失败记录，用来挡住口令爆破
CREATE TABLE IF NOT EXISTS login_fail (
  ip TEXT NOT NULL,
  ts TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_login_fail ON login_fail (ip, ts);
