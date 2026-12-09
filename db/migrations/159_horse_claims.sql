-- 159: horse claims (Imam 2026-12-10). A member asks to be recorded as a
-- horse's owner (or co-owner, or the agent selling it for the owner). An
-- admin checks it once; approving sets horses.owner_id. Only the verified
-- owner (or an admin) can list the horse on EQX, and their listing goes
-- live without a second review. Rerun-safe.
CREATE TABLE IF NOT EXISTS horse_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  horse_id UUID NOT NULL REFERENCES horses(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  relation TEXT NOT NULL CHECK (relation IN ('owner', 'co_owner', 'agent')),
  esnz_number TEXT CHECK (char_length(esnz_number) <= 40),
  note TEXT CHECK (char_length(note) <= 500),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_at TIMESTAMPTZ,
  UNIQUE (horse_id, user_id)
);
CREATE INDEX IF NOT EXISTS horse_claims_status_idx ON horse_claims (status, created_at);
ALTER TABLE horse_claims ENABLE ROW LEVEL SECURITY;
