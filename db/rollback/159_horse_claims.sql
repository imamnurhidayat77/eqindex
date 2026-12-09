-- Rollback 159: drops the claims table. Owners already set on horses stay.
DROP TABLE IF EXISTS horse_claims;
