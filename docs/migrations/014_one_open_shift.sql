-- Enforce at most one open shift at a time (fail clearly if duplicates already exist)
DO $$
DECLARE
  open_count INT;
BEGIN
  SELECT COUNT(*) INTO open_count FROM shifts WHERE status = 'open';
  IF open_count > 1 THEN
    RAISE EXCEPTION 'Cannot create uq_shifts_one_open: found % open shifts. Close extra open shifts before running migration 014.', open_count;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_shifts_one_open
  ON shifts (status)
  WHERE status = 'open';
