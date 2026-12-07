import { query } from '../db.js';
import { getSettings } from '../utils/helpers.js';
import { getOrderForPrint } from './loadOrder.js';
import { printSlip } from './printers.js';
import { buildReceipt } from './templates/receipt.js';
import { buildKitchenTicket } from './templates/kitchenTicket.js';
import { buildCancelSlip } from './templates/cancelSlip.js';

const POLL_INTERVAL_MS = 2000;
const MAX_AUTO_RETRIES = 3;

function formatError(err) {
  return err?.message || err?.code || String(err);
}

async function resetStuckJobs() {
  const { rowCount } = await query(
    `UPDATE print_jobs
     SET status = 'pending'
     WHERE status = 'printing'`
  );
  if (rowCount > 0) {
    console.log(`[print-worker] Reset ${rowCount} stuck 'printing' job(s) to 'pending'`);
  }
}

async function claimDueJobs() {
  // Claim pending jobs plus failed jobs whose backoff (10s * retries) has elapsed
  const { rows } = await query(
    `UPDATE print_jobs
     SET status = 'printing',
         last_attempt_at = now()
     WHERE id IN (
       SELECT id
       FROM print_jobs
       WHERE status = 'pending'
          OR (
            status = 'failed'
            AND retries < $1
            AND (
              last_attempt_at IS NULL
              OR last_attempt_at + (retries * interval '10 seconds') <= now()
            )
          )
       ORDER BY id
       LIMIT 5
       FOR UPDATE SKIP LOCKED
     )
     RETURNING *`,
    [MAX_AUTO_RETRIES]
  );
  return rows;
}

async function processJob(job) {
  try {
    const [order, settings] = await Promise.all([
      getOrderForPrint(job.order_id),
      getSettings(),
    ]);

    if (!order) {
      throw new Error(`Order #${job.order_id} not found`);
    }

    let lines;
    if (job.job_type === 'cancel') {
      lines = buildCancelSlip(order);
    } else if (job.printer === 'cashier') {
      lines = buildReceipt(order, settings);
    } else if (job.printer === 'kitchen') {
      lines = buildKitchenTicket(order);
    } else {
      throw new Error(`Unknown printer: ${job.printer}`);
    }

    if (job.is_reprint) {
      lines = ['*** REPRINT ***', ...lines];
    }

    const result = await printSlip(job.printer, lines, settings);

    await query(
      `UPDATE print_jobs
       SET status = 'printed', printed_at = now(), last_error = NULL
       WHERE id = $1`,
      [job.id]
    );

    console.log(
      `[print-worker] Printed job #${job.id} (order #${order.order_no}, ${job.printer}) -> ${result}`
    );
  } catch (err) {
    const errorMessage = formatError(err);
    try {
      const { rows } = await query(
        `UPDATE print_jobs
         SET status = 'failed',
             retries = retries + 1,
             last_error = $2,
             last_attempt_at = now()
         WHERE id = $1
         RETURNING retries`,
        [job.id, errorMessage]
      );

      const newRetries = rows[0]?.retries ?? MAX_AUTO_RETRIES;
      console.error(
        `[print-worker] Job #${job.id} (${job.printer}) failed (attempt ${newRetries}/${MAX_AUTO_RETRIES}): ${errorMessage}`
      );

      if (newRetries < MAX_AUTO_RETRIES) {
        console.log(
          `[print-worker] Job #${job.id} eligible for durable retry in ${10 * newRetries}s`
        );
      } else {
        console.error(
          `[print-worker] Job #${job.id} reached ${MAX_AUTO_RETRIES} failures; manual retry required`
        );
      }
    } catch (dbErr) {
      console.error(`[print-worker] Failed to record error for job #${job.id}:`, formatError(dbErr));
    }
  }
}

let wakeHandler = null;

export function wakePrintWorker() {
  wakeHandler?.();
}

export function startPrintWorker() {
  let stopped = false;
  let polling = false;
  let rerunRequested = false;
  let timer = null;

  async function tick() {
    if (stopped) return;
    if (polling) {
      rerunRequested = true;
      return;
    }
    polling = true;
    try {
      do {
        rerunRequested = false;
        const jobs = await claimDueJobs();
        for (const job of jobs) {
          await processJob(job);
        }
      } while (!stopped && rerunRequested);
    } catch (err) {
      console.error('[print-worker] Poll cycle error:', formatError(err));
    } finally {
      polling = false;
      if (!stopped) {
        if (timer) clearTimeout(timer);
        timer = setTimeout(tick, POLL_INTERVAL_MS);
        timer.unref?.();
      }
    }
  }

  wakeHandler = () => {
    if (stopped) return;
    if (polling) {
      rerunRequested = true;
      return;
    }
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    void tick();
  };

  resetStuckJobs()
    .catch((err) => {
      console.error('[print-worker] Failed to reset stuck jobs on startup:', formatError(err));
    })
    .finally(() => {
      if (!stopped) {
        console.log('[print-worker] Started (polling every 2s)');
        timer = setTimeout(tick, POLL_INTERVAL_MS);
        timer.unref?.();
      }
    });

  return () => {
    stopped = true;
    wakeHandler = null;
    if (timer) clearTimeout(timer);
  };
}
