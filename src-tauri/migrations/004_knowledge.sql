-- Wissen: Fragen, die Mortel aus Aufgaben ableitet, und Leanders Antworten darauf.
-- Beantwortetes Wissen fließt in künftige Vorschläge (Teilaufgaben, "Pass auf"-Hinweise) ein.
CREATE TABLE knowledge (
  id          INTEGER PRIMARY KEY,
  question    TEXT NOT NULL,
  answer      TEXT,
  why         TEXT,
  area        TEXT,
  topic_id    INTEGER REFERENCES topics(id) ON DELETE SET NULL,
  task_id     INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  status      TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen','beantwortet','verworfen')),
  source      TEXT NOT NULL DEFAULT 'ki',
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  answered_at TEXT
);
CREATE INDEX knowledge_status ON knowledge(status);

CREATE TRIGGER knowledge_ai AFTER INSERT ON knowledge WHEN new.status = 'beantwortet' BEGIN
  INSERT INTO search(kind, ref_id, title, body) VALUES ('knowledge', new.id, new.question, coalesce(new.answer, ''));
END;
CREATE TRIGGER knowledge_au AFTER UPDATE ON knowledge BEGIN
  DELETE FROM search WHERE kind = 'knowledge' AND ref_id = old.id;
  INSERT INTO search(kind, ref_id, title, body)
  SELECT 'knowledge', new.id, new.question, coalesce(new.answer, '') WHERE new.status = 'beantwortet';
END;
CREATE TRIGGER knowledge_ad AFTER DELETE ON knowledge BEGIN
  DELETE FROM search WHERE kind = 'knowledge' AND ref_id = old.id;
END;
