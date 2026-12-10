-- Tagesplan: Blöcke auf einer Zeitleiste, verweisen auf Aufgaben oder sind freie Blöcke (Meeting, Pause)
CREATE TABLE day_plan (
  id         INTEGER PRIMARY KEY,
  day        TEXT NOT NULL,             -- YYYY-MM-DD
  task_id    INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
  title      TEXT,                      -- nur für freie Blöcke
  start      TEXT NOT NULL,             -- HH:MM
  minutes    INTEGER NOT NULL DEFAULT 30,
  lane       INTEGER NOT NULL DEFAULT 0, -- 0 = Hauptspur, 1 = läuft nebenher
  note       TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX day_plan_day ON day_plan(day, start);

-- Wo steht ein Thema? idee | richtung (Richtung fehlt) | umsetzung | wartet; blocker = worauf es wartet
ALTER TABLE topics ADD COLUMN phase TEXT;
ALTER TABLE topics ADD COLUMN blocker TEXT;
