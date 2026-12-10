-- Herkunft importierter Daten, damit ein zweiter Import nichts doppelt anlegt
ALTER TABLE tasks ADD COLUMN source_key TEXT;
ALTER TABLE entries ADD COLUMN source_key TEXT;
ALTER TABLE topics ADD COLUMN source_key TEXT;
CREATE UNIQUE INDEX tasks_source_key ON tasks(source_key) WHERE source_key IS NOT NULL;
CREATE UNIQUE INDEX entries_source_key ON entries(source_key) WHERE source_key IS NOT NULL;
CREATE UNIQUE INDEX topics_source_key ON topics(source_key) WHERE source_key IS NOT NULL;
