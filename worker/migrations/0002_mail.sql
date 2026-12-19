-- 邮件推送配置：单行表（id 恒为 1）
CREATE TABLE IF NOT EXISTS mail_settings (
  id                INTEGER PRIMARY KEY CHECK (id = 1),
  enabled           INTEGER NOT NULL DEFAULT 0,
  host              TEXT NOT NULL DEFAULT 'smtp.qq.com',
  port              INTEGER NOT NULL DEFAULT 465,
  user              TEXT NOT NULL DEFAULT '',
  pass              TEXT NOT NULL DEFAULT '',
  from_name         TEXT NOT NULL DEFAULT '护理专升本雷达',
  feed_key          TEXT NOT NULL DEFAULT '',
  test_requested_at TEXT,
  last_sent_at      TEXT,
  last_sent_count   INTEGER,
  last_error        TEXT,
  updated_at        TEXT
);

-- 收件人
CREATE TABLE IF NOT EXISTS mail_recipients (
  email      TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);
