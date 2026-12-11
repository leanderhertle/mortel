-- Stadt-Builder: Leander baut seine Stadt selbst, mit Steinen aus erledigten Aufgaben
CREATE TABLE city_pieces (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  i INTEGER NOT NULL,
  j INTEGER NOT NULL,
  stage INTEGER NOT NULL DEFAULT 0,
  flip INTEGER NOT NULL DEFAULT 0,
  topic_id INTEGER REFERENCES topics(id) ON DELETE SET NULL,
  spent INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX city_pieces_tile ON city_pieces(i, j);
-- Ausgaben (negativ) und Rückgaben beim Abreißen (positiv). Verdient wird über erledigte Sachen.
CREATE TABLE city_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  delta INTEGER NOT NULL,
  reason TEXT,
  at TEXT NOT NULL
);
