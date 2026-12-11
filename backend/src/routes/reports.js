import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  getKarachiToday,
  handleRouteError,
  HttpError,
  isValidDateString,
  parsePositiveInt,
  resolveDateRange,
  roundMoney,
  toNumber,
} from '../utils/helpers.js';

const VALID_PAYMENT_METHODS = ['cash', 'card', 'online', 'credit'];
const MAX_REPORT_RANGE_DAYS = 366;

function parseOptionalPaymentMethod(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const val = String(raw);
  if (!VALID_PAYMENT_METHODS.includes(val)) {
    throw new HttpError(400, 'payment_method must be one of: cash, card, online, credit');
  }
  return val;
}

function resolveMonthParamRange(monthParam) {
  const raw = String(monthParam);
  if (!/^\d{4}-\d{2}$/.test(raw) || !isValidDateString(`${raw}-01`)) {
    throw new HttpError(400, 'month must be in YYYY-MM format');
  }
  const [year, month] = raw.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    from: `${raw}-01`,
    to: `${raw}-${String(lastDay).padStart(2, '0')}`,
  };
}

function assertRangeWithinMaxDays(from, to, maxDays = MAX_REPORT_RANGE_DAYS) {
  const fromMs = Date.parse(`${from}T00:00:00Z`);
  const toMs = Date.parse(`${to}T00:00:00Z`);
  const inclusiveDays = Math.round((toMs - fromMs) / 86400000) + 1;
  if (inclusiveDays > maxDays) {
    throw new HttpError(400, `Date range cannot exceed ${maxDays} days`);
  }
}

async function getTopItems(queryFn, from, to, limit = 10, paymentMethod = null) {
  const { rows } = paymentMethod
    ? await queryFn(
        `SELECT oi.item_name, oi.variant_name, SUM(oi.qty) AS qty, SUM(oi.line_total) AS amount
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE o.status <> 'cancelled'
           AND o.order_date BETWEEN $1::date AND $2::date
           AND o.payment_method = $3
         GROUP BY oi.item_name, oi.variant_name
         ORDER BY amount DESC, qty DESC, oi.item_name ASC
         LIMIT $4`,
        [from, to, paymentMethod, limit]
      )
    : await queryFn(
        `SELECT item_name, variant_name, SUM(qty) AS qty, SUM(amount) AS amount
         FROM v_item_sales
         WHERE day BETWEEN $1::date AND $2::date
         GROUP BY item_name, variant_name
         ORDER BY amount DESC, qty DESC, item_name ASC
         LIMIT $3`,
        [from, to, limit]
      );

  return rows.map((row) => ({
    item_name: row.item_name,
    variant_name: row.variant_name,
    qty: toNumber(row.qty),
    amount: toNumber(row.amount),
  }));
}

function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(headers, rows) {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  // UTF-8 BOM lets Excel render Urdu script properly
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

export function createReportsRouter({
  queryFn = query,
  requireAuthMw = requireAuth,
  requireRoleMw = requireRole,
} = {}) {
  const router = Router();

router.get('/reports/sales', requireAuthMw, requireRoleMw('admin'), async (req, res) => {
  try {
    const { from, to } = resolveDateRange(req.query.from, req.query.to);
    const paymentMethod = parseOptionalPaymentMethod(req.query.payment_method);

    const dailySalesQuery = paymentMethod
      ? queryFn(
          `SELECT to_char(order_date, 'YYYY-MM-DD') AS day,
                  COUNT(*)::int AS orders,
                  COALESCE(SUM(total), 0) AS sales
           FROM orders
           WHERE status <> 'cancelled'
             AND order_date BETWEEN $1::date AND $2::date
             AND payment_method = $3
           GROUP BY order_date
           ORDER BY order_date ASC`,
          [from, to, paymentMethod]
        )
      : queryFn(
          `SELECT to_char(day, 'YYYY-MM-DD') AS day, orders, sales
           FROM v_daily_sales
           WHERE day BETWEEN $1::date AND $2::date
           ORDER BY day ASC`,
          [from, to]
        );

    const [dailySalesRes, dailyPurchasesRes, topItems] = await Promise.all([
      dailySalesQuery,
      queryFn(
        `SELECT to_char(day, 'YYYY-MM-DD') AS day, purchases
         FROM v_daily_purchases
         WHERE day BETWEEN $1::date AND $2::date
         ORDER BY day ASC`,
        [from, to]
      ),
      getTopItems(queryFn, from, to, 10, paymentMethod),
    ]);

    return res.json({
      daily_sales: dailySalesRes.rows.map((r) => ({
        day: r.day,
        orders: toNumber(r.orders),
        sales: toNumber(r.sales),
      })),
      daily_purchases: dailyPurchasesRes.rows.map((r) => ({
        day: r.day,
        purchases: toNumber(r.purchases),
      })),
      top_items: topItems,
    });
  } catch (err) {
    return handleRouteError(res, err, 'GET /reports/sales');
  }
});

router.get('/reports/top-items', requireAuthMw, requireRoleMw('admin'), async (req, res) => {
  try {
    const { from, to } = resolveDateRange(req.query.from, req.query.to);
    const paymentMethod = parseOptionalPaymentMethod(req.query.payment_method);
    const limit =
      req.query.limit !== undefined && req.query.limit !== ''
        ? parsePositiveInt(req.query.limit, 'limit')
        : 10;

    if (limit > 100) {
      throw new HttpError(400, 'limit cannot exceed 100');
    }

    const items = await getTopItems(queryFn, from, to, limit, paymentMethod);
    return res.json(items);
  } catch (err) {
    return handleRouteError(res, err, 'GET /reports/top-items');
  }
});

router.get('/reports/monthly', requireAuthMw, requireRoleMw('admin'), async (req, res) => {
  try {
    const rawFrom = req.query.from !== undefined && req.query.from !== '' ? String(req.query.from) : null;
    const rawTo = req.query.to !== undefined && req.query.to !== '' ? String(req.query.to) : null;
    const rawMonth = req.query.month !== undefined && req.query.month !== '' ? String(req.query.month) : null;

    let rows;
    if (!rawFrom && !rawTo && !rawMonth) {
      ({ rows } = await queryFn(
        `SELECT to_char(month, 'YYYY-MM-DD') AS month, orders, sales, purchases, expenses, profit
         FROM v_monthly_summary
         ORDER BY month ASC`
      ));
    } else {
      let from = rawFrom;
      let to = rawTo;

      if (!from && !to && rawMonth) {
        ({ from, to } = resolveMonthParamRange(rawMonth));
      } else {
        if (from !== null && !isValidDateString(from)) {
          throw new HttpError(400, 'from must be a valid YYYY-MM-DD date');
        }
        if (to !== null && !isValidDateString(to)) {
          throw new HttpError(400, 'to must be a valid YYYY-MM-DD date');
        }
        if (from !== null && to !== null) {
          if (from > to) {
            throw new HttpError(400, 'from date cannot be after to date');
          }
          assertRangeWithinMaxDays(from, to);
        }
      }

      ({ rows } = await queryFn(
        `WITH filtered_orders AS (
           SELECT order_date, total
           FROM orders
           WHERE status <> 'cancelled'
             AND ($1::date IS NULL OR order_date >= $1::date)
             AND ($2::date IS NULL OR order_date <= $2::date)
         ),
         filtered_purchases AS (
           SELECT purchase_date, total_amount
           FROM purchases
           WHERE ($1::date IS NULL OR purchase_date >= $1::date)
             AND ($2::date IS NULL OR purchase_date <= $2::date)
         ),
         filtered_expenses AS (
           SELECT expense_date, amount
           FROM expenses
           WHERE ($1::date IS NULL OR expense_date >= $1::date)
             AND ($2::date IS NULL OR expense_date <= $2::date)
         ),
         mo AS (
           SELECT date_trunc('month', order_date)::date AS month FROM filtered_orders
           UNION
           SELECT date_trunc('month', purchase_date)::date AS month FROM filtered_purchases
           UNION
           SELECT date_trunc('month', expense_date)::date AS month FROM filtered_expenses
         ),
         s AS (
           SELECT date_trunc('month', order_date)::date AS month, COUNT(*) AS orders, SUM(total) AS sales
           FROM filtered_orders GROUP BY 1
         ),
         p AS (
           SELECT date_trunc('month', purchase_date)::date AS month, SUM(total_amount) AS purchases
           FROM filtered_purchases GROUP BY 1
         ),
         e AS (
           SELECT date_trunc('month', expense_date)::date AS month, SUM(amount) AS expenses
           FROM filtered_expenses GROUP BY 1
         )
         SELECT to_char(mo.month, 'YYYY-MM-DD') AS month,
                COALESCE(s.orders, 0)    AS orders,
                COALESCE(s.sales, 0)     AS sales,
                COALESCE(p.purchases, 0) AS purchases,
                COALESCE(e.expenses, 0)  AS expenses,
                COALESCE(s.sales, 0) - COALESCE(p.purchases, 0) - COALESCE(e.expenses, 0) AS profit
         FROM mo
         LEFT JOIN s ON s.month = mo.month
         LEFT JOIN p ON p.month = mo.month
         LEFT JOIN e ON e.month = mo.month
         ORDER BY mo.month ASC`,
        [from, to]
      ));
    }

    return res.json(
      rows.map((r) => ({
        month: r.month,
        orders: toNumber(r.orders),
        sales: toNumber(r.sales),
        purchases: toNumber(r.purchases),
        expenses: toNumber(r.expenses),
        profit: toNumber(r.profit),
      }))
    );
  } catch (err) {
    return handleRouteError(res, err, 'GET /reports/monthly');
  }
});

router.get('/reports/purchase-items', requireAuthMw, requireRoleMw('admin'), async (req, res) => {
  try {
    let from;
    let to;

    if (req.query.from || req.query.to) {
      ({ from, to } = resolveDateRange(req.query.from, req.query.to));
    } else if (req.query.month) {
      ({ from, to } = resolveMonthParamRange(req.query.month));
    } else {
      ({ from, to } = resolveDateRange(undefined, undefined));
    }
    assertRangeWithinMaxDays(from, to);

    const { rows } = await queryFn(
      `SELECT to_char(date_trunc('month', p.purchase_date)::date, 'YYYY-MM-DD') AS month,
              MIN(trim(pi.item_name)) AS item_name,
              pi.unit,
              SUM(pi.qty) AS qty,
              SUM(pi.line_total) AS amount
       FROM purchase_items pi
       JOIN purchases p ON p.id = pi.purchase_id
       WHERE p.purchase_date BETWEEN $1::date AND $2::date
       GROUP BY date_trunc('month', p.purchase_date)::date, lower(trim(pi.item_name)), pi.unit
       ORDER BY month ASC, amount DESC, item_name ASC`,
      [from, to]
    );

    return res.json(
      rows.map((r) => ({
        month: r.month,
        item_name: r.item_name,
        unit: r.unit,
        qty: toNumber(r.qty),
        amount: toNumber(r.amount),
      }))
    );
  } catch (err) {
    return handleRouteError(res, err, 'GET /reports/purchase-items');
  }
});

router.get('/reports/purchases', requireAuthMw, requireRoleMw('admin'), async (req, res) => {
  try {
    const { from, to } = resolveDateRange(req.query.from, req.query.to);

    const [dailyRes, supplierRes] = await Promise.all([
      queryFn(
        `SELECT to_char(day, 'YYYY-MM-DD') AS day, purchases
         FROM v_daily_purchases
         WHERE day BETWEEN $1::date AND $2::date
         ORDER BY day ASC`,
        [from, to]
      ),
      queryFn(
        `SELECT p.supplier_id,
                COALESCE(s.name, 'No Supplier') AS supplier_name,
                COUNT(*)::int AS purchase_count,
                COALESCE(SUM(p.total_amount), 0) AS total_amount,
                COALESCE(SUM(p.paid_amount), 0) AS paid_amount
         FROM purchases p
         LEFT JOIN suppliers s ON s.id = p.supplier_id
         WHERE p.purchase_date BETWEEN $1::date AND $2::date
         GROUP BY p.supplier_id, s.name
         ORDER BY total_amount DESC, supplier_name ASC`,
        [from, to]
      ),
    ]);

    return res.json({
      daily: dailyRes.rows.map((r) => ({
        day: r.day,
        purchases: toNumber(r.purchases),
      })),
      by_supplier: supplierRes.rows.map((r) => ({
        supplier_id: r.supplier_id,
        supplier_name: r.supplier_name,
        purchase_count: toNumber(r.purchase_count),
        total_amount: toNumber(r.total_amount),
        paid_amount: toNumber(r.paid_amount),
      })),
    });
  } catch (err) {
    return handleRouteError(res, err, 'GET /reports/purchases');
  }
});

router.get('/reports/profit', requireAuthMw, requireRoleMw('admin'), async (req, res) => {
  try {
    const { from, to } = resolveDateRange(req.query.from, req.query.to);

    const [salesRes, purchasesRes, expensesRes] = await Promise.all([
      queryFn(
        `SELECT COALESCE(SUM(total), 0) AS sales
         FROM orders
         WHERE status <> 'cancelled'
           AND order_date BETWEEN $1::date AND $2::date`,
        [from, to]
      ),
      queryFn(
        `SELECT COALESCE(SUM(total_amount), 0) AS purchases
         FROM purchases
         WHERE purchase_date BETWEEN $1::date AND $2::date`,
        [from, to]
      ),
      queryFn(
        `SELECT COALESCE(SUM(amount), 0) AS expenses
         FROM expenses
         WHERE expense_date BETWEEN $1::date AND $2::date`,
        [from, to]
      ),
    ]);

    const sales = roundMoney(toNumber(salesRes.rows[0].sales));
    const purchases = roundMoney(toNumber(purchasesRes.rows[0].purchases));
    const expenses = roundMoney(toNumber(expensesRes.rows[0].expenses));
    const profit = roundMoney(sales - purchases - expenses);

    return res.json({ sales, purchases, expenses, profit });
  } catch (err) {
    return handleRouteError(res, err, 'GET /reports/profit');
  }
});

router.get('/reports/cashier-sales', requireAuthMw, requireRoleMw('admin'), async (req, res) => {
  try {
    const { from, to } = resolveDateRange(req.query.from, req.query.to);
    const paymentMethod = parseOptionalPaymentMethod(req.query.payment_method);
    const params = paymentMethod ? [from, to, paymentMethod] : [from, to];
    const methodFilter = paymentMethod ? ' AND o.payment_method = $3' : '';

    const { rows } = await queryFn(
      `SELECT o.created_by AS user_id,
              u.name AS cashier_name,
              COUNT(*) FILTER (WHERE o.status <> 'cancelled')::int AS orders,
              COALESCE(SUM(o.total) FILTER (WHERE o.status <> 'cancelled'), 0) AS sales,
              COUNT(*) FILTER (WHERE o.status = 'cancelled')::int AS cancelled
       FROM orders o
       LEFT JOIN users u ON u.id = o.created_by
       WHERE o.order_date BETWEEN $1::date AND $2::date${methodFilter}
       GROUP BY o.created_by, u.name
       ORDER BY sales DESC, orders DESC, cashier_name ASC`,
      params
    );

    return res.json(
      rows.map((r) => ({
        user_id: r.user_id === null ? null : toNumber(r.user_id),
        cashier_name: r.cashier_name ?? null,
        orders: toNumber(r.orders),
        sales: roundMoney(toNumber(r.sales)),
        cancelled: toNumber(r.cancelled),
      }))
    );
  } catch (err) {
    return handleRouteError(res, err, 'GET /reports/cashier-sales');
  }
});

// GET /reports/credit (admin only)
router.get('/reports/credit', requireAuthMw, requireRoleMw('admin'), async (req, res) => {
  try {
    let asOf = null;
    if (req.query.as_of !== undefined && req.query.as_of !== '') {
      asOf = String(req.query.as_of);
      if (!isValidDateString(asOf)) {
        throw new HttpError(400, 'as_of must be a valid YYYY-MM-DD date');
      }
    }

    const params = asOf ? [asOf] : [];
    const orderDateClause = asOf ? ' AND o.order_date <= $1::date' : '';
    const paymentDateClause = asOf ? " AND (p.created_at AT TIME ZONE 'Asia/Karachi')::date <= $1::date" : '';

    const { rows } = await queryFn(
      `SELECT c.id, c.name, c.phone, c.credit_limit, c.is_active,
              COALESCE(o_agg.credit_orders_total, 0) AS credit_orders_total,
              COALESCE(p_agg.payments_total, 0) AS payments_total,
              COALESCE(o_agg.credit_orders_total, 0) - COALESCE(p_agg.payments_total, 0) AS balance,
              o_agg.oldest_credit_order_date,
              p_agg.last_payment_date
       FROM customers c
       LEFT JOIN (
         SELECT o.customer_id,
                SUM(o.total) AS credit_orders_total,
                to_char(MIN(o.order_date), 'YYYY-MM-DD') AS oldest_credit_order_date
         FROM orders o
         WHERE o.payment_method = 'credit'
           AND o.status <> 'cancelled'
           AND o.customer_id IS NOT NULL${orderDateClause}
         GROUP BY o.customer_id
       ) o_agg ON o_agg.customer_id = c.id
       LEFT JOIN (
         SELECT p.customer_id,
                SUM(p.amount) AS payments_total,
                to_char(MAX((p.created_at AT TIME ZONE 'Asia/Karachi')::date), 'YYYY-MM-DD') AS last_payment_date
         FROM customer_payments p
         WHERE p.voided_at IS NULL${paymentDateClause}
         GROUP BY p.customer_id
       ) p_agg ON p_agg.customer_id = c.id
       WHERE COALESCE(o_agg.credit_orders_total, 0) - COALESCE(p_agg.payments_total, 0) > 0
       ORDER BY balance DESC, c.name ASC, c.id ASC`,
      params
    );

    const customers = rows.map((r) => ({
      id: r.id,
      name: r.name,
      phone: r.phone,
      credit_limit: r.credit_limit === null ? null : toNumber(r.credit_limit),
      is_active: r.is_active,
      credit_orders_total: roundMoney(toNumber(r.credit_orders_total)),
      payments_total: roundMoney(toNumber(r.payments_total)),
      balance: roundMoney(toNumber(r.balance)),
      oldest_credit_order_date: r.oldest_credit_order_date ?? null,
      last_payment_date: r.last_payment_date ?? null,
    }));

    const outstandingTotal = roundMoney(customers.reduce((sum, c) => sum + c.balance, 0));

    return res.json({
      as_of: asOf,
      outstanding_total: outstandingTotal,
      customers_count: customers.length,
      customers,
    });
  } catch (err) {
    return handleRouteError(res, err, 'GET /reports/credit');
  }
});

router.get('/reports/export', requireAuthMw, requireRoleMw('admin'), async (req, res) => {
  try {
    const type = String(req.query.type || '');
    if (!['sales', 'purchases', 'expenses', 'credit_ledger'].includes(type)) {
      throw new HttpError(400, 'type must be one of: sales, purchases, expenses, credit_ledger');
    }

    const { from, to } = resolveDateRange(req.query.from, req.query.to);

    const paymentMethod = parseOptionalPaymentMethod(req.query.payment_method);

    let csv;
    if (type === 'sales') {
      const exportParams = paymentMethod ? [from, to, paymentMethod] : [from, to];
      const paymentFilterClause = paymentMethod ? ' AND o.payment_method = $3' : '';
      const { rows } = await queryFn(
        `SELECT to_char(o.order_date, 'YYYY-MM-DD') AS order_date, o.order_no, o.order_type,
                o.status, o.subtotal, o.discount, o.tax_amount, o.service_charge, o.delivery_charge,
                o.total, o.payment_method, o.payment_status,
                COALESCE(c.name, o.customer_name) AS customer_name
         FROM orders o
         LEFT JOIN customers c ON c.id = o.customer_id
         WHERE o.status <> 'cancelled'
           AND o.order_date BETWEEN $1::date AND $2::date${paymentFilterClause}
         ORDER BY o.order_date ASC, o.order_no ASC`,
        exportParams
      );
      csv = toCsv(
        [
          'order_date',
          'order_no',
          'order_type',
          'status',
          'subtotal',
          'discount',
          'tax_amount',
          'service_charge',
          'delivery_charge',
          'total',
          'payment_method',
          'payment_status',
          'customer_name',
        ],
        rows.map((r) => [
          r.order_date,
          r.order_no,
          r.order_type,
          r.status,
          r.subtotal,
          r.discount,
          r.tax_amount,
          r.service_charge,
          r.delivery_charge,
          r.total,
          r.payment_method,
          r.payment_status,
          r.customer_name,
        ])
      );
    } else if (type === 'credit_ledger') {
      const customerId =
        req.query.customer_id !== undefined && req.query.customer_id !== ''
          ? parsePositiveInt(req.query.customer_id, 'customer_id')
          : null;
      const ledgerParams = customerId ? [from, to, customerId] : [from, to];
      const custFilterOrder = customerId ? ' AND o.customer_id = $3' : '';
      const custFilterPayment = customerId ? ' AND p.customer_id = $3' : '';

      const { rows } = await queryFn(
        `SELECT entry_date, entry_type, reference_id, order_no, customer_id, customer_name,
                customer_phone, method, amount, status, note, created_by
         FROM (
           SELECT to_char(o.order_date, 'YYYY-MM-DD') AS entry_date,
                  'credit_order' AS entry_type,
                  o.id AS reference_id,
                  o.order_no,
                  o.customer_id,
                  c.name AS customer_name,
                  c.phone AS customer_phone,
                  o.payment_method AS method,
                  o.total AS amount,
                  o.status,
                  o.notes AS note,
                  u.name AS created_by,
                  o.created_at AS entry_at
           FROM orders o
           JOIN customers c ON c.id = o.customer_id
           LEFT JOIN users u ON u.id = o.created_by
           WHERE o.payment_method = 'credit'
             AND o.order_date BETWEEN $1::date AND $2::date${custFilterOrder}

           UNION ALL

           SELECT to_char((p.created_at AT TIME ZONE 'Asia/Karachi')::date, 'YYYY-MM-DD') AS entry_date,
                  CASE WHEN p.voided_at IS NULL THEN 'payment' ELSE 'voided_payment' END AS entry_type,
                  p.id AS reference_id,
                  NULL::int AS order_no,
                  p.customer_id,
                  c.name AS customer_name,
                  c.phone AS customer_phone,
                  p.method,
                  p.amount,
                  CASE WHEN p.voided_at IS NULL THEN 'posted' ELSE 'voided' END AS status,
                  p.note,
                  u.name AS created_by,
                  p.created_at AS entry_at
           FROM customer_payments p
           JOIN customers c ON c.id = p.customer_id
           LEFT JOIN users u ON u.id = p.created_by
           WHERE (p.created_at AT TIME ZONE 'Asia/Karachi')::date BETWEEN $1::date AND $2::date${custFilterPayment}
         ) ledger
         ORDER BY entry_at ASC, entry_type ASC, reference_id ASC`,
        ledgerParams
      );

      csv = toCsv(
        [
          'entry_date',
          'entry_type',
          'reference_id',
          'order_no',
          'customer_id',
          'customer_name',
          'customer_phone',
          'method',
          'amount',
          'status',
          'note',
          'created_by',
        ],
        rows.map((r) => [
          r.entry_date,
          r.entry_type,
          r.reference_id,
          r.order_no,
          r.customer_id,
          r.customer_name,
          r.customer_phone,
          r.method,
          r.amount,
          r.status,
          r.note,
          r.created_by,
        ])
      );
    } else if (type === 'purchases') {
      const { rows } = await queryFn(
        `SELECT to_char(p.purchase_date, 'YYYY-MM-DD') AS purchase_date,
                COALESCE(s.name, '') AS supplier_name,
                p.total_amount, p.paid_amount, p.notes
         FROM purchases p
         LEFT JOIN suppliers s ON s.id = p.supplier_id
         WHERE p.purchase_date BETWEEN $1::date AND $2::date
         ORDER BY p.purchase_date ASC, p.id ASC`,
        [from, to]
      );
      csv = toCsv(
        ['purchase_date', 'supplier_name', 'total_amount', 'paid_amount', 'notes'],
        rows.map((r) => [
          r.purchase_date,
          r.supplier_name,
          r.total_amount,
          r.paid_amount,
          r.notes,
        ])
      );
    } else {
      const { rows } = await queryFn(
        `SELECT to_char(expense_date, 'YYYY-MM-DD') AS expense_date,
                title, amount, notes
         FROM expenses
         WHERE expense_date BETWEEN $1::date AND $2::date
         ORDER BY expense_date ASC, id ASC`,
        [from, to]
      );
      csv = toCsv(
        ['expense_date', 'title', 'amount', 'notes'],
        rows.map((r) => [r.expense_date, r.title, r.amount, r.notes])
      );
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${type}-${from}-to-${to}.csv"`
    );
    return res.send(Buffer.from(csv, 'utf8'));
  } catch (err) {
    return handleRouteError(res, err, 'GET /reports/export');
  }
});

  return router;
}

export default createReportsRouter();
