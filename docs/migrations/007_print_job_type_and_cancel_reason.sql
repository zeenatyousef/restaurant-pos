-- Add job_type to print_jobs so cancel slips can be distinguished
-- from normal order slips.
ALTER TABLE print_jobs
  ADD COLUMN IF NOT EXISTS job_type TEXT NOT NULL DEFAULT 'order'
  CHECK (job_type IN ('order', 'cancel'));

-- Optional cancellation reason on the order itself (audit_log also keeps it).
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;
