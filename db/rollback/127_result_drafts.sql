-- Rollback of 127_result_drafts.sql. Drops every unpublished draft.
-- Published results are untouched (they live in round_results).
DROP TABLE IF EXISTS result_drafts;
