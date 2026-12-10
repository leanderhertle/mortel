-- Workbench: frei verschobene Kacheln (Versatz zur automatischen Anordnung)
ALTER TABLE nodes ADD COLUMN dx REAL NOT NULL DEFAULT 0;
ALTER TABLE nodes ADD COLUMN dy REAL NOT NULL DEFAULT 0;
ALTER TABLE topics ADD COLUMN wb_dx REAL NOT NULL DEFAULT 0;
ALTER TABLE topics ADD COLUMN wb_dy REAL NOT NULL DEFAULT 0;
