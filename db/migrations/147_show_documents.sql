-- Files an organiser attaches to a show (prize list, schedule, map, rules),
-- shown to riders on the entry page. Bytes live in the row (<= 5 MB each).
CREATE TABLE IF NOT EXISTS show_documents (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id   UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  title      TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  filename   TEXT NOT NULL,
  mime       TEXT NOT NULL,
  size_bytes INT  NOT NULL,
  data       BYTEA NOT NULL,
  sort       INT  NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS show_documents_event_idx ON show_documents (event_id, sort, created_at);
