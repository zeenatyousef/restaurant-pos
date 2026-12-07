import { Router } from 'express';
import { query, withTransaction } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { getSettings } from '../utils/helpers.js';
import {
  handleRouteError,
  HttpError,
  parseNonNegativeNumber,
  roundMoney,
  toNumber,
  writeAuditLog,
} from '../utils/helpers.js';
import { printSlip } from '../printing/printers.js';
import { buildZReport } from '../printing/templates/zReport.js';

const router = Router();

async function getOpenShift(client) {
  const { rows } = await client.query(
    "SELECT * FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1"
  );
  return rows[0] || null;
}

// Aggregate orders stamped with the given shift_id.
async function computeSummary(client, shiftId) {
  const { rows } = await client.query(
    `SELECT status, payment_method, payment_status, total, discount
     FROM orders
     WHERE shift_id = $1`,
    [shiftId]
  );

  let salesTotal = 0;
  let cashSales = 0;
  let cardSales = 0;
  let onlineSales = 0;
  let refundsTotal = 0;
  let discountsTotal = 0;
  let ordersCount = 0;
  let cancelledCount = 0;

  for (const o of rows) {
    const total = toNumber(o.total) || 0;
    const discount = toNumber(o.discount) || 0;
    if (o.status === 'cancelled') {
      cancelledCount += 1;
      if (o.payment_status === 'refunded') {
        refundsTotal += total;
      }
      // cancelled-order discounts are excluded
      continue;
    }
    ordersCount += 1;
    salesTotal += total;
    discountsTotal += discount;
    if (o.payment_status === 'paid') {
      if (o.payment_method === 'cash') cashSales += total;
      else if (o.payment_method === 'card') cardSales += total;
      else if (o.payment_method === 'online') onlineSales += total;
    }
  }

  return {
    salesTotal: roundMoney(salesTotal),
    cashSales: roundMoney(cashSales),
    cardSales: roundMoney(cardSales),
    onlineSales: roundMoney(onlineSales),
    refundsTotal: roundMoney(refundsTotal),
    discountsTotal: roundMoney(discountsTotal),
    ordersCount,
    cancelledCount,
  };
}

// GET /shifts/preview
router.get('/shifts/preview', requireAuth, requireRole('admin', 'cashier'), async (req, res) => {
  try {
    const result = await withTransaction(async (client) => {
      const shift = await getOpenShift(client);
      if (!shift) {
        return { openShift: null, summary: null };
      }
      const summary = await computeSummary(client, shift.id);
      return { openShift: shift, summary };
    });
    res.json(result);
  } catch (err) {
    return handleRouteError(res, err, 'GET /shifts/preview');
  }
});

// POST /shifts/close
router.post('/shifts/close', requireAuth, requireRole('admin', 'cashier'), async (req, res) => {
  try {
    const closingCash = parseNonNegativeNumber(req.body?.closing_cash ?? 0, 'closing_cash');
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() || null : null;

    const result = await withTransaction(async (client) => {
      const shift = await getOpenShift(client);
      if (!shift) {
        throw new HttpError(400, 'No open shift to close');
      }
      const openingCash = toNumber(shift.opening_cash) || 0;

      const summary = await computeSummary(client, shift.id);
      const expectedCash = roundMoney(openingCash + summary.cashSales - summary.refundsTotal);
      const variance = roundMoney(closingCash - expectedCash);

      const { rows: updated } = await client.query(
        `UPDATE shifts
         SET closed_at = now(),
             closed_by = $1,
             opening_cash = $2,
             closing_cash = $3,
             status = 'closed',
             notes = COALESCE($4, notes),
             sales_total = $5,
             cash_sales = $6,
             card_sales = $7,
             online_sales = $8,
             refunds_total = $9,
             discounts_total = $10,
             orders_count = $11,
             cancelled_count = $12,
             expected_cash = $13,
             variance = $14,
             summary = $15::jsonb
         WHERE id = $16
         RETURNING *`,
        [
          req.user.id,
          openingCash,
          closingCash,
          notes,
          summary.salesTotal,
          summary.cashSales,
          summary.cardSales,
          summary.onlineSales,
          summary.refundsTotal,
          summary.discountsTotal,
          summary.ordersCount,
          summary.cancelledCount,
          expectedCash,
          variance,
          JSON.stringify({ ...summary, openingCash, closingCash, expectedCash, variance }),
          shift.id,
        ]
      );
      const closedShift = updated[0];

      await writeAuditLog(client, {
        userId: req.user.id,
        action: 'shift.close',
        entity: 'shifts',
        entityId: closedShift.id,
        details: {
          sales_total: summary.salesTotal,
          cash_sales: summary.cashSales,
          refunds: summary.refundsTotal,
          expected_cash: expectedCash,
          variance,
        },
      });

      return { shift: closedShift, summary, expectedCash, variance };
    });

    const { shift, summary, expectedCash, variance } = result;

    let printResult = null;
    let printError = null;
    try {
      const settings = await getSettings();
      const closedByName = req.user?.name || req.user?.username || '';
      const lines = buildZReport(
        {
          closed_at: shift.closed_at,
          closed_by_name: closedByName,
          opening_cash: shift.opening_cash,
          closing_cash: shift.closing_cash,
          orders_count: shift.orders_count,
          cancelled_count: shift.cancelled_count,
          sales_total: shift.sales_total,
          cash_sales: shift.cash_sales,
          card_sales: shift.card_sales,
          online_sales: shift.online_sales,
          refunds_total: shift.refunds_total,
          discounts_total: shift.discounts_total,
          expected_cash: shift.expected_cash,
          variance: shift.variance,
          notes: shift.notes,
        },
        settings
      );
      printResult = await printSlip('cashier', lines, settings);
    } catch (err) {
      printError = err?.message || String(err);
    }

    res.json({
      shift,
      summary: { ...summary, expectedCash, variance },
      print: printResult ? { ok: true, result: printResult } : { ok: false, error: printError },
    });
  } catch (err) {
    return handleRouteError(res, err, 'POST /shifts/close');
  }
});

// POST /shifts/open  (optional manual open with float)
router.post('/shifts/open', requireAuth, requireRole('admin', 'cashier'), async (req, res) => {
  try {
    const openingCash = parseNonNegativeNumber(req.body?.opening_cash ?? 0, 'opening_cash');
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() || null : null;
    const result = await withTransaction(async (client) => {
      const existing = await getOpenShift(client);
      if (existing) {
        throw new HttpError(400, 'A shift is already open');
      }
      const { rows } = await client.query(
        `INSERT INTO shifts (opened_at, opened_by, status, opening_cash, notes)
         VALUES (now(), $1, 'open', $2, $3) RETURNING *`,
        [req.user.id, openingCash, notes]
      );
      await writeAuditLog(client, {
        userId: req.user.id,
        action: 'shift.open',
        entity: 'shifts',
        entityId: rows[0].id,
        details: { opening_cash: openingCash },
      });
      return rows[0];
    });
    res.json(result);
  } catch (err) {
    return handleRouteError(res, err, 'POST /shifts/open');
  }
});

// GET /shifts
router.get('/shifts', requireAuth, requireRole('admin', 'cashier'), async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT id, opened_at, closed_at, opened_by, closed_by, opening_cash, closing_cash, status,
              sales_total, cash_sales, card_sales, online_sales, refunds_total, discounts_total,
              orders_count, cancelled_count, expected_cash, variance, notes
       FROM shifts ORDER BY id DESC LIMIT 50`
    );
    res.json(rows);
  } catch (err) {
    return handleRouteError(res, err, 'GET /shifts');
  }
});

export default router;
