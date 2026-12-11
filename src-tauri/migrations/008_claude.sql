-- Was Claude (über die Claude-Verbindung) in Mortel eingetragen hat, damit es sich rückgängig machen lässt
CREATE TABLE IF NOT EXISTS claude_log (
  id       INTEGER PRIMARY KEY,
  session  TEXT NOT NULL,
  at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  action   TEXT NOT NULL,          -- 'neu' oder 'geaendert'
  tbl      TEXT NOT NULL,          -- topics, tasks, entries, nodes
  row_id   INTEGER NOT NULL,
  before   TEXT,                   -- JSON der alten Werte bei 'geaendert'
  summary  TEXT,
  undone   INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS claude_log_session ON claude_log(session, id);
