-- Normalize appendSequence strictly in historical ("createdAt" ASC, "id" ASC) order so
-- any rows present before 20261205160000 never inherit PostgreSQL heap-order inversion
-- when an earlier checkpoint was updated (e.g. signed off) after a newer checkpoint was inserted.
-- Negative temporary values free colliding positive slots without violating pi_audit_cp_append_seq_key.
WITH ordered AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (ORDER BY "createdAt" ASC, "id" ASC)::INTEGER AS target_seq
  FROM "PaperImplementationAuditCheckpointRecord"
)
UPDATE "PaperImplementationAuditCheckpointRecord" AS target
SET "appendSequence" = -ordered.target_seq
FROM ordered
WHERE target."id" = ordered."id"
  AND target."appendSequence" <> ordered.target_seq;

UPDATE "PaperImplementationAuditCheckpointRecord"
SET "appendSequence" = -"appendSequence"
WHERE "appendSequence" < 0;

SELECT setval(
  pg_get_serial_sequence('"PaperImplementationAuditCheckpointRecord"', 'appendSequence'),
  COALESCE((SELECT MAX("appendSequence") FROM "PaperImplementationAuditCheckpointRecord"), 0) + 1,
  false
);
