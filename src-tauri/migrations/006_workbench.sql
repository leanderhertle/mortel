-- Workbench: Baum aus Strängen und Ästen. Stränge sind Knoten ohne Eltern, die Leander selbst anlegt.
CREATE TABLE nodes (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  parent_id  INTEGER REFERENCES nodes(id) ON DELETE CASCADE,
  sort       INTEGER NOT NULL DEFAULT 0,
  collapsed  INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX nodes_parent ON nodes(parent_id);

-- Wo ein Thema im Baum hängt (NULL = noch ohne Platz)
ALTER TABLE topics ADD COLUMN node_id INTEGER REFERENCES nodes(id) ON DELETE SET NULL;

-- Gemerkte Umsortierungen, damit Gemini lernt, wo Leander Dinge haben will
CREATE TABLE placements (
  id         INTEGER PRIMARY KEY,
  topic_name TEXT NOT NULL,
  from_path  TEXT,
  to_path    TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
