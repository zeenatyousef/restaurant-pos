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
import { calculateShiftZReport } from '../utils/zReportMath.js';

export function createShiftsRouter({
  queryFn = query,
  withTransactionFn = withTransaction,
  requireAuthMw = requireAuth,
  requireRoleMw = requireRole,
  getSettingsFn = getSettings,
  printSlipFn = printSlip,
  writeAuditLogFn = writeAuditLog,
} = {}) {
  const router = Router();

async function getOpenShift(client) {
  const { rows } = await client.query(
    "SELECT * FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1"
  );
  return rows[0] || null;
}

// Aggregate orders created in the given shift, paid orders cancelled, and Udhar recoveries collected during this shift.
async function computeSummary(client, shift) {
  const [
    { rows: shiftOrders },
    { rows: cancelledOrdersInShift },
    { rows: shiftPayments },
    { rows: voidedCrossShiftCreditPayments },
  ] = await Promise.all([
    client.query(
      `SELECT id, status, payment_method, payment_status, total, discount
       FROM orders
       WHERE shift_id = $1`,
      [shift.id]
    ),
    client.query(
      `SELECT id, status, payment_method, payment_status, total
       FROM orders
       WHERE status = 'cancelled'
         AND payment_status IN ('paid', 'refunded')
         AND (
           cancelled_shift_id = $1
           OR (
             cancelled_shift_id IS NULL
             AND (
               (cancelled_at IS NOT NULL AND cancelled_at >= $2 AND ($3::timestamptz IS NULL OR cancelled_at <= $3))
               OR (cancelled_at IS NULL AND shift_id = $1)
             )
           )
         )`,
      [shift.id, shift.opened_at, shift.closed_at || null]
    ),
    client.query(
      `SELECT id, amount, method, voided_at
       FROM customer_payments
       WHERE shift_id = $1`,
      [shift.id]
    ),
    client.query(
      `SELECT p.amount, p.method
       FROM customer_payments p
       JOIN orders o ON o.id = p.order_id
       WHERE o.cancelled_shift_id = $1
         AND p.voided_at IS NOT NULL
         AND p.shift_id <> $1`,
      [shift.id]
    ),
  ]);

  return calculateShiftZReport({
    shiftOrders,
    cancelledOrdersInShift,
    shiftPayments,
    voidedCrossShiftCreditPayments,
    openingCash: shift.opening_cash,
  });
}

// GET /shifts/preview
router.get('/shifts/preview', requireAuthMw, requireRoleMw('admin', 'cashier'), async (req, res) => {
  try {
    const result = await withTransactionFn(async (client) => {
      const shift = await getOpenShift(client);
      if (!shift) {
        return { openShift: null, summary: null };
      }
      const summary = await computeSummary(client, shift);
      return {
        openShift: {
          ...shift,
          sales_total: summary.salesTotal,
          cash_sales: summary.cashSalesGross,
          cash_sales_gross: summary.cashSalesGross,
          card_sales: summary.cardSales,
          online_sales: summary.onlineSales,
          credit_sales: summary.creditSales,
          credit_recoveries_cash: summary.creditRecoveriesCash,
          credit_recoveries_card: summary.creditRecoveriesCard,
          credit_recoveries_online: summary.creditRecoveriesOnline,
          credit_recoveries_total: summary.creditRecoveriesTotal,
          refunds_total: summary.cashRefunds,
          cash_refunds: summary.cashRefunds,
          card_refunds: summary.cardRefunds,
          online_refunds: summary.onlineRefunds,
          discounts_total: summary.discountsTotal,
          orders_count: summary.ordersCount,
          cancelled_count: summary.cancelledCount,
          expected_cash: summary.expectedCash,
        },
        summary,
      };
    });
    res.json(result);
  } catch (err) {
    return handleRouteError(res, err, 'GET /shifts/preview');
  }
});

// POST /shifts/close
router.post('/shifts/close', requireAuthMw, requireRoleMw('admin', 'cashier'), async (req, res) => {
  try {
    const closingCash = parseNonNegativeNumber(req.body?.closing_cash ?? 0, 'closing_cash');
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() || null : null;

    const result = await withTransactionFn(async (client) => {
      const shift = await getOpenShift(client);
      if (!shift) {
        throw new HttpError(400, 'No open shift to close');
      }
      const openingCash = toNumber(shift.opening_cash) || 0;

      const summary = await computeSummary(client, shift);
      const expectedCash = summary.expectedCash;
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
          summary.cashSalesGross,
          summary.cardSales,
          summary.onlineSales,
          summary.cashRefunds,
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

      await writeAuditLogFn(client, {
        userId: req.user.id,
        action: 'shift.close',
        entity: 'shifts',
        entityId: closedShift.id,
        details: {
          sales_total: summary.salesTotal,
          cash_sales_gross: summary.cashSalesGross,
          online_sales: summary.onlineSales,
          credit_sales: summary.creditSales,
          credit_recoveries_cash: summary.creditRecoveriesCash,
          credit_recoveries_card: summary.creditRecoveriesCard,
          credit_recoveries_online: summary.creditRecoveriesOnline,
          cash_refunds: summary.cashRefunds,
          card_refunds: summary.cardRefunds,
          online_refunds: summary.onlineRefunds,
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
      const settings = await getSettingsFn();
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
          cash_sales_gross: summary.cashSalesGross,
          card_sales: shift.card_sales,
          online_sales: shift.online_sales,
          credit_sales: summary.creditSales,
          credit_recoveries_cash: summary.creditRecoveriesCash,
          credit_recoveries_card: summary.creditRecoveriesCard,
          credit_recoveries_online: summary.creditRecoveriesOnline,
          credit_recoveries_total: summary.creditRecoveriesTotal,
          refunds_total: shift.refunds_total,
          cash_refunds: summary.cashRefunds,
          card_refunds: summary.cardRefunds,
          online_refunds: summary.onlineRefunds,
          discounts_total: shift.discounts_total,
          expected_cash: shift.expected_cash,
          variance: shift.variance,
          notes: shift.notes,
        },
        settings
      );
      printResult = await printSlipFn('cashier', lines, settings);
    } catch (err) {
      printError = err?.message || String(err);
    }

    res.json({
      shift: {
        ...shift,
        cash_sales_gross: summary.cashSalesGross,
        credit_sales: summary.creditSales,
        credit_recoveries_cash: summary.creditRecoveriesCash,
        credit_recoveries_card: summary.creditRecoveriesCard,
        credit_recoveries_online: summary.creditRecoveriesOnline,
        credit_recoveries_total: summary.creditRecoveriesTotal,
        cash_refunds: summary.cashRefunds,
        card_refunds: summary.cardRefunds,
        online_refunds: summary.onlineRefunds,
      },
      summary: { ...summary, expectedCash, variance },
      print: printResult ? { ok: true, result: printResult } : { ok: false, error: printError },
    });
  } catch (err) {
    return handleRouteError(res, err, 'POST /shifts/close');
  }
});

// POST /shifts/open  (optional manual open with float)
router.post('/shifts/open', requireAuthMw, requireRoleMw('admin', 'cashier'), async (req, res) => {
  try {
    const openingCash = parseNonNegativeNumber(req.body?.opening_cash ?? 0, 'opening_cash');
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() || null : null;
    let result;
    try {
      result = await withTransactionFn(async (client) => {
        const existing = await getOpenShift(client);
        if (existing) {
          throw new HttpError(400, 'A shift is already open');
        }
        const { rows } = await client.query(
          `INSERT INTO shifts (opened_at, opened_by, status, opening_cash, notes)
           VALUES (now(), $1, 'open', $2, $3) RETURNING *`,
          [req.user.id, openingCash, notes]
        );
        await writeAuditLogFn(client, {
          userId: req.user.id,
          action: 'shift.open',
          entity: 'shifts',
          entityId: rows[0].id,
          details: { opening_cash: openingCash },
        });
        return rows[0];
      });
    } catch (err) {
      if (err?.code === '23505') {
        throw new HttpError(400, 'A shift is already open');
      }
      throw err;
    }
    res.json(result);
  } catch (err) {
    return handleRouteError(res, err, 'POST /shifts/open');
  }
});

// GET /shifts
router.get('/shifts', requireAuthMw, requireRoleMw('admin', 'cashier'), async (req, res) => {
  try {
    const { rows } = await queryFn(
      `SELECT id, opened_at, closed_at, opened_by, closed_by, opening_cash, closing_cash, status,
              sales_total, cash_sales, card_sales, online_sales, refunds_total, discounts_total,
              orders_count, cancelled_count, expected_cash, variance, notes, summary
       FROM shifts ORDER BY id DESC LIMIT 50`
    );
    const enriched = rows.map((row) => ({
      ...row,
      cash_sales_gross: row.summary?.cashSalesGross ?? row.cash_sales,
      credit_sales: row.summary?.creditSales ?? 0,
      credit_recoveries_cash: row.summary?.creditRecoveriesCash ?? 0,
      credit_recoveries_card: row.summary?.creditRecoveriesCard ?? 0,
      credit_recoveries_online: row.summary?.creditRecoveriesOnline ?? 0,
      credit_recoveries_total: row.summary?.creditRecoveriesTotal ?? 0,
      cash_refunds: row.summary?.cashRefunds ?? row.refunds_total,
      card_refunds: row.summary?.cardRefunds ?? 0,
      online_refunds: row.summary?.onlineRefunds ?? 0,
    }));
    res.json(enriched);
  } catch (err) {
    return handleRouteError(res, err, 'GET /shifts');
  }
});

  return router;
}

export default createShiftsRouter();
