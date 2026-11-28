-- Daily Workers AI usage (cost guard) and per-IP rate limiting.

CREATE TABLE IF NOT EXISTS ai_usage (
  day TEXT PRIMARY KEY,            -- UTC date, YYYY-MM-DD
  calls INTEGER NOT NULL DEFAULT 0,
  neurons REAL NOT NULL DEFAULT 0,
  tripped_reason TEXT,             -- set on any Workers AI error: demo rules for the rest of the day
  tripped_at TEXT
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (key, window_start)
);
CREATE INDEX IF NOT EXISTS idx_rate_limits_window ON rate_limits (window_start);

ALTER TABLE emails ADD COLUMN fallback_reason TEXT;
