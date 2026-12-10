-- Geschätzter Aufwand in Stunden (z. B. aus Claude-Handoffs), für einen ehrlicheren Werkbericht
ALTER TABLE tasks ADD COLUMN effort_hours REAL;
