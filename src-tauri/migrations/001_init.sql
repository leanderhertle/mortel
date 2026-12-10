-- Mortel Grundschema

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE people (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone      TEXT,
  department TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE topics (
  id            INTEGER PRIMARY KEY,
  name          TEXT NOT NULL,
  area          TEXT,
  status        TEXT NOT NULL DEFAULT 'offen'
                CHECK (status IN ('offen','in_arbeit','wartet','erledigt')),
  description   TEXT,
  is_win        INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_activity TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  done_at       TEXT
);

CREATE TABLE entries (
  id            INTEGER PRIMARY KEY,
  original      TEXT NOT NULL,          -- wird nie überschrieben
  clean         TEXT,                   -- aufgeräumte Fassung (KI oder Hand)
  topic_id      INTEGER REFERENCES topics(id) ON DELETE SET NULL,
  person_id     INTEGER REFERENCES people(id) ON DELETE SET NULL,
  source        TEXT NOT NULL DEFAULT 'erfassen',
  ai_state      TEXT NOT NULL DEFAULT 'neu'
                CHECK (ai_state IN ('neu','vorschlag','uebernommen','verworfen','aus','fehler')),
  ai_suggestion TEXT,                   -- JSON
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX entries_topic ON entries(topic_id, created_at);
CREATE INDEX entries_created ON entries(created_at);

CREATE TABLE tasks (
  id         INTEGER PRIMARY KEY,
  title      TEXT NOT NULL,
  notes      TEXT,
  due        TEXT,                      -- YYYY-MM-DD (lokal)
  due_time   TEXT,                      -- HH:MM optional
  done_at    TEXT,
  topic_id   INTEGER REFERENCES topics(id) ON DELETE SET NULL,
  entry_id   INTEGER REFERENCES entries(id) ON DELETE SET NULL,
  person_id  INTEGER REFERENCES people(id) ON DELETE SET NULL,
  is_win     INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX tasks_open ON tasks(done_at, due);
CREATE INDEX tasks_topic ON tasks(topic_id);

CREATE TABLE day_closings (
  day        TEXT PRIMARY KEY,          -- YYYY-MM-DD
  summary    TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Volltextsuche über alles
CREATE VIRTUAL TABLE search USING fts5(
  kind UNINDEXED, ref_id UNINDEXED, title, body,
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TRIGGER entries_ai AFTER INSERT ON entries BEGIN
  INSERT INTO search(kind, ref_id, title, body)
  VALUES ('entry', new.id, '', new.original || ' ' || coalesce(new.clean, ''));
  UPDATE topics SET last_activity = max(last_activity, new.created_at) WHERE id = new.topic_id;
END;
CREATE TRIGGER entries_au AFTER UPDATE ON entries BEGIN
  DELETE FROM search WHERE kind = 'entry' AND ref_id = old.id;
  INSERT INTO search(kind, ref_id, title, body)
  VALUES ('entry', new.id, '', new.original || ' ' || coalesce(new.clean, ''));
END;
CREATE TRIGGER entries_topic_au AFTER UPDATE OF topic_id ON entries
WHEN new.topic_id IS NOT NULL BEGIN
  UPDATE topics SET last_activity = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = new.topic_id;
END;
CREATE TRIGGER entries_ad AFTER DELETE ON entries BEGIN
  DELETE FROM search WHERE kind = 'entry' AND ref_id = old.id;
END;

CREATE TRIGGER topics_ai AFTER INSERT ON topics BEGIN
  INSERT INTO search(kind, ref_id, title, body)
  VALUES ('topic', new.id, new.name, coalesce(new.area, '') || ' ' || coalesce(new.description, ''));
END;
CREATE TRIGGER topics_au AFTER UPDATE OF name, area, description ON topics BEGIN
  DELETE FROM search WHERE kind = 'topic' AND ref_id = old.id;
  INSERT INTO search(kind, ref_id, title, body)
  VALUES ('topic', new.id, new.name, coalesce(new.area, '') || ' ' || coalesce(new.description, ''));
END;
CREATE TRIGGER topics_ad AFTER DELETE ON topics BEGIN
  DELETE FROM search WHERE kind = 'topic' AND ref_id = old.id;
END;

CREATE TRIGGER tasks_ai AFTER INSERT ON tasks BEGIN
  INSERT INTO search(kind, ref_id, title, body)
  VALUES ('task', new.id, new.title, coalesce(new.notes, ''));
  UPDATE topics SET last_activity = max(last_activity, new.created_at) WHERE id = new.topic_id;
END;
CREATE TRIGGER tasks_au AFTER UPDATE OF title, notes ON tasks BEGIN
  DELETE FROM search WHERE kind = 'task' AND ref_id = old.id;
  INSERT INTO search(kind, ref_id, title, body)
  VALUES ('task', new.id, new.title, coalesce(new.notes, ''));
END;
CREATE TRIGGER tasks_done_au AFTER UPDATE OF done_at ON tasks
WHEN new.done_at IS NOT NULL AND new.topic_id IS NOT NULL BEGIN
  UPDATE topics SET last_activity = max(last_activity, new.done_at) WHERE id = new.topic_id;
END;
CREATE TRIGGER tasks_ad AFTER DELETE ON tasks BEGIN
  DELETE FROM search WHERE kind = 'task' AND ref_id = old.id;
END;
