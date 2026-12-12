import { Router } from 'express';
import { query, withTransaction } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { getOrCreateOpenShift } from '../utils/shifts.js';
import {
  getCustomerBalanceSummary,
  MAX_CREDIT_AMOUNT,
  MAX_CUSTOMER_NAME_LENGTH,
  MAX_CUSTOMER_PHONE_LENGTH,
  MAX_PAYMENT_NOTE_LENGTH,
  MIN_CUSTOMER_PHONE_LENGTH,
} from '../utils/customers.js';
import {
  handleRouteError,
  HttpError,
  parsePositiveInt,
  roundMoney,
  toNumber,
  writeAuditLog,
} from '../utils/helpers.js';

const VALID_PAYMENT_RECOVERY_METHODS = ['cash', 'card', 'online'];

function parseCustomerName(value) {
  if (typeof value !== 'string') {
    throw new HttpError(400, 'name must be a string');
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new HttpError(400, 'name is required');
  }
  if (trimmed.length > MAX_CUSTOMER_NAME_LENGTH) {
    throw new HttpError(400, `name cannot exceed ${MAX_CUSTOMER_NAME_LENGTH} characters`);
  }
  return trimmed;
}

function parseCustomerPhone(value) {
  if (typeof value !== 'string') {
    throw new HttpError(400, 'phone must be a string');
  }
  const trimmed = value.trim();
  if (
    trimmed.length < MIN_CUSTOMER_PHONE_LENGTH ||
    trimmed.length > MAX_CUSTOMER_PHONE_LENGTH ||
    !/^[0-9+\-\s]+$/.test(trimmed) ||
    !/\d/.test(trimmed)
  ) {
    throw new HttpError(
      400,
      `phone must be ${MIN_CUSTOMER_PHONE_LENGTH}-${MAX_CUSTOMER_PHONE_LENGTH} characters using digits, +, -, or spaces`
    );
  }
  return trimmed;
}

function parseCreditLimit(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'boolean') {
    throw new HttpError(400, 'credit_limit must be a non-negative number or null');
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || num > MAX_CREDIT_AMOUNT) {
    throw new HttpError(400, `credit_limit must be between 0 and ${MAX_CREDIT_AMOUNT}`);
  }
  const rounded = roundMoney(num);
  return rounded === 0 ? null : rounded;
}

function parsePaymentAmount(value) {
  if (typeof value === 'boolean' || value === null || value === undefined || value === '') {
    throw new HttpError(400, 'amount must be a positive number');
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0 || num > MAX_CREDIT_AMOUNT) {
    throw new HttpError(400, `amount must be greater than 0 and at most ${MAX_CREDIT_AMOUNT}`);
  }
  const rounded = roundMoney(num);
  if (rounded <= 0) {
    throw new HttpError(400, 'amount must be greater than 0');
  }
  return rounded;
}

function parseOptionalNote(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new HttpError(400, 'note must be a string');
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_PAYMENT_NOTE_LENGTH) {
    throw new HttpError(400, `note cannot exceed ${MAX_PAYMENT_NOTE_LENGTH} characters`);
  }
  return trimmed;
}

function formatCustomerRow(row) {
  const creditOrdersTotal = roundMoney(toNumber(row.credit_orders_total) || 0);
  const paymentsTotal = roundMoney(toNumber(row.payments_total) || 0);
  const balance =
    row.balance !== undefined
      ? roundMoney(toNumber(row.balance) || 0)
      : roundMoney(creditOrdersTotal - paymentsTotal);

  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    credit_limit: row.credit_limit === null ? null : toNumber(row.credit_limit),
    is_active: row.is_active,
    created_at: row.created_at,
    created_by: row.created_by ?? null,
    credit_orders_total: creditOrdersTotal,
    payments_total: paymentsTotal,
    balance,
  };
}

export function createCustomersRouter({
  queryFn = query,
  withTransactionFn = withTransaction,
  getOrCreateOpenShiftFn = getOrCreateOpenShift,
  getCustomerBalanceSummaryFn = getCustomerBalanceSummary,
  requireAuthMw = requireAuth,
  requireRoleMw = requireRole,
  writeAuditLogFn = writeAuditLog,
} = {}) {
  const router = Router();

  // GET /customers?active=&q= (staff: admin or cashier)
  router.get('/customers', requireAuthMw, requireRoleMw('admin', 'cashier'), async (req, res) => {
    try {
      const { active, q } = req.query;
      const conditions = [];
      const params = [];

      if (active !== undefined && active !== '') {
        if (active !== 'true' && active !== 'false') {
          throw new HttpError(400, 'active must be true or false');
        }
        params.push(active === 'true');
        conditions.push(`c.is_active = $${params.length}`);
      }

      if (q !== undefined && String(q).trim() !== '') {
        const escaped = String(q).trim().replace(/[\\%_]/g, '\\$&');
        params.push(`%${escaped}%`);
        conditions.push(`(c.name ILIKE $${params.length} ESCAPE '\\' OR c.phone ILIKE $${params.length} ESCAPE '\\')`);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const { rows } = await queryFn(
        `SELECT c.id, c.name, c.phone, c.credit_limit, c.is_active, c.created_at, c.created_by,
                COALESCE(o_agg.credit_orders_total, 0) AS credit_orders_total,
                COALESCE(p_agg.payments_total, 0) AS payments_total,
                COALESCE(o_agg.credit_orders_total, 0) - COALESCE(p_agg.payments_total, 0) AS balance
         FROM customers c
         LEFT JOIN (
           SELECT customer_id, SUM(total) AS credit_orders_total
           FROM orders
           WHERE payment_method = 'credit' AND status <> 'cancelled' AND customer_id IS NOT NULL
           GROUP BY customer_id
         ) o_agg ON o_agg.customer_id = c.id
         LEFT JOIN (
           SELECT customer_id, SUM(amount) AS payments_total
           FROM customer_payments
           WHERE voided_at IS NULL
           GROUP BY customer_id
         ) p_agg ON p_agg.customer_id = c.id
         ${whereClause}
         ORDER BY balance DESC, c.name ASC, c.id ASC`,
        params
      );

      return res.json(rows.map(formatCustomerRow));
    } catch (err) {
      return handleRouteError(res, err, 'GET /customers');
    }
  });

  // POST /customers (admin or cashier; cashier cannot set credit_limit)
  router.post('/customers', requireAuthMw, requireRoleMw('admin', 'cashier'), async (req, res) => {
    try {
      const body = req.body || {};
      const name = parseCustomerName(body.name);
      const phone = parseCustomerPhone(body.phone);
      if (
        req.user.role !== 'admin' &&
        body.credit_limit !== undefined &&
        body.credit_limit !== null &&
        body.credit_limit !== ''
      ) {
        throw new HttpError(400, 'Only admin can set a credit limit');
      }
      const creditLimit = req.user.role === 'admin' ? parseCreditLimit(body.credit_limit) : null;

      const created = await withTransactionFn(async (client) => {
        const { rows } = await client.query(
          `INSERT INTO customers (name, phone, credit_limit, created_by)
           VALUES ($1, $2, $3, $4)
           RETURNING id, name, phone, credit_limit, is_active, created_at, created_by`,
          [name, phone, creditLimit, req.user.id]
        );
        const customer = rows[0];

        await writeAuditLogFn(client, {
          userId: req.user.id,
          action: 'customer.create',
          entity: 'customers',
          entityId: customer.id,
          details: { name: customer.name, phone: customer.phone, credit_limit: creditLimit },
        });

        return formatCustomerRow({ ...customer, credit_orders_total: 0, payments_total: 0, balance: 0 });
      });

      return res.status(201).json(created);
    } catch (err) {
      return handleRouteError(res, err, 'POST /customers', 'An active customer with this phone number already exists');
    }
  });

  // PATCH /customers/:id (admin only)
  router.patch('/customers/:id', requireAuthMw, requireRoleMw('admin'), async (req, res) => {
    try {
      const id = parsePositiveInt(req.params.id, 'customer id');
      const { name, phone, credit_limit, is_active } = req.body || {};

      if (
        name === undefined &&
        phone === undefined &&
        credit_limit === undefined &&
        is_active === undefined
      ) {
        throw new HttpError(400, 'At least one of name, phone, credit_limit, or is_active is required');
      }

      const nextNameInput = name !== undefined ? parseCustomerName(name) : undefined;
      const nextPhoneInput = phone !== undefined ? parseCustomerPhone(phone) : undefined;
      const nextLimitInput = credit_limit !== undefined ? parseCreditLimit(credit_limit) : undefined;
      if (is_active !== undefined && typeof is_active !== 'boolean') {
        throw new HttpError(400, 'is_active must be a boolean');
      }

      const updated = await withTransactionFn(async (client) => {
        const { rows } = await client.query(
          `SELECT id, name, phone, credit_limit, is_active, created_at, created_by
           FROM customers WHERE id = $1 FOR UPDATE`,
          [id]
        );
        if (rows.length === 0) {
          throw new HttpError(404, 'Customer not found');
        }
        const existing = rows[0];

        const nextName = nextNameInput !== undefined ? nextNameInput : existing.name;
        const nextPhone = nextPhoneInput !== undefined ? nextPhoneInput : existing.phone;
        const nextLimit =
          nextLimitInput !== undefined
            ? nextLimitInput
            : existing.credit_limit === null
              ? null
              : toNumber(existing.credit_limit);
        const nextActive = is_active !== undefined ? is_active : existing.is_active;

        const { rows: updatedRows } = await client.query(
          `UPDATE customers
           SET name = $1, phone = $2, credit_limit = $3, is_active = $4
           WHERE id = $5
           RETURNING id, name, phone, credit_limit, is_active, created_at, created_by`,
          [nextName, nextPhone, nextLimit, nextActive, id]
        );
        const row = updatedRows[0];
        const summary = await getCustomerBalanceSummaryFn(client, id);

        const isDeactivate = existing.is_active && nextActive === false;
        await writeAuditLogFn(client, {
          userId: req.user.id,
          action: isDeactivate ? 'customer.deactivate' : 'customer.update',
          entity: 'customers',
          entityId: id,
          details: {
            old: {
              name: existing.name,
              phone: existing.phone,
              credit_limit: existing.credit_limit === null ? null : toNumber(existing.credit_limit),
              is_active: existing.is_active,
            },
            new: {
              name: row.name,
              phone: row.phone,
              credit_limit: row.credit_limit === null ? null : toNumber(row.credit_limit),
              is_active: row.is_active,
            },
          },
        });

        return formatCustomerRow({ ...row, ...summary });
      });

      return res.json(updated);
    } catch (err) {
      return handleRouteError(res, err, 'PATCH /customers/:id', 'An active customer with this phone number already exists');
    }
  });

  // GET /customers/:id (staff: customer + balance + credit orders + payments statement)
  router.get('/customers/:id', requireAuthMw, requireRoleMw('admin', 'cashier'), async (req, res) => {
    try {
      const id = parsePositiveInt(req.params.id, 'customer id');
      const { rows: custRows } = await queryFn(
        `SELECT id, name, phone, credit_limit, is_active, created_at, created_by
         FROM customers WHERE id = $1`,
        [id]
      );
      if (custRows.length === 0) {
        throw new HttpError(404, 'Customer not found');
      }

      const [summary, ordersRes, paymentsRes] = await Promise.all([
        getCustomerBalanceSummaryFn({ query: queryFn }, id),
        queryFn(
          `SELECT id, to_char(order_date, 'YYYY-MM-DD') AS order_date, order_no, serial_no,
                  order_type, status, total, shift_id, cancellation_reason, cancelled_at, created_at
           FROM orders
           WHERE customer_id = $1 AND payment_method = 'credit'
           ORDER BY created_at DESC, id DESC`,
          [id]
        ),
        queryFn(
          `SELECT p.id, p.customer_id, p.order_id, o.order_no, p.amount, p.method, p.note, p.shift_id,
                  p.created_by, u1.name AS created_by_name, p.created_at,
                  p.voided_at, p.voided_by, u2.name AS voided_by_name
           FROM customer_payments p
           LEFT JOIN orders o ON o.id = p.order_id
           LEFT JOIN users u1 ON u1.id = p.created_by
           LEFT JOIN users u2 ON u2.id = p.voided_by
           WHERE p.customer_id = $1
           ORDER BY p.created_at DESC, p.id DESC`,
          [id]
        ),
      ]);

      const customer = formatCustomerRow({ ...custRows[0], ...summary });
      return res.json({
        ...customer,
        credit_orders: ordersRes.rows.map((o) => ({
          ...o,
          total: toNumber(o.total),
        })),
        payments: paymentsRes.rows.map((p) => ({
          ...p,
          amount: toNumber(p.amount),
        })),
      });
    } catch (err) {
      return handleRouteError(res, err, 'GET /customers/:id');
    }
  });

  // POST /customers/:id/payments (staff: admin or cashier)
  router.post('/customers/:id/payments', requireAuthMw, requireRoleMw('admin', 'cashier'), async (req, res) => {
    try {
      const customerId = parsePositiveInt(req.params.id, 'customer id');
      const { amount, method, note } = req.body || {};

      const parsedAmount = parsePaymentAmount(amount);
      if (!VALID_PAYMENT_RECOVERY_METHODS.includes(method)) {
        throw new HttpError(400, 'method must be one of: cash, card, online');
      }
      const cleanNote = parseOptionalNote(note);

      const result = await withTransactionFn(async (client) => {
        const { rows: custRows } = await client.query(
          'SELECT id, name, phone, is_active FROM customers WHERE id = $1 FOR UPDATE',
          [customerId]
        );
        if (custRows.length === 0) {
          throw new HttpError(404, 'Customer not found');
        }
        const customer = custRows[0];

        const summary = await getCustomerBalanceSummaryFn(client, customerId);
        if (summary.balance <= 0) {
          throw new HttpError(400, 'Customer has no remaining balance to collect');
        }
        if (parsedAmount > summary.balance) {
          throw new HttpError(
            400,
            `Payment amount (Rs ${parsedAmount}) cannot exceed remaining balance (Rs ${summary.balance})`
          );
        }

        const shiftId = await getOrCreateOpenShiftFn(client, req.user.id);

        const { rows: payRows } = await client.query(
          `INSERT INTO customer_payments (customer_id, amount, method, note, shift_id, created_by)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, customer_id, amount, method, note, shift_id, created_by, created_at, voided_at, voided_by`,
          [customerId, parsedAmount, method, cleanNote, shiftId, req.user.id]
        );
        const payment = {
          ...payRows[0],
          amount: toNumber(payRows[0].amount),
        };
        const balanceAfter = roundMoney(summary.balance - parsedAmount);

        await writeAuditLogFn(client, {
          userId: req.user.id,
          action: 'customer_payment.create',
          entity: 'customer_payments',
          entityId: payment.id,
          details: {
            customer_id: customerId,
            customer_name: customer.name,
            amount: parsedAmount,
            method,
            note: cleanNote,
            shift_id: shiftId,
            balance_before: summary.balance,
            balance_after: balanceAfter,
          },
        });

        return {
          payment,
          customer_id: customerId,
          balance_before: summary.balance,
          balance_after: balanceAfter,
        };
      });

      return res.status(201).json(result);
    } catch (err) {
      return handleRouteError(res, err, 'POST /customers/:id/payments');
    }
  });

  // POST /customers/payments/:paymentId/void (admin only; current open shift only)
  router.post(
    '/customers/payments/:paymentId/void',
    requireAuthMw,
    requireRoleMw('admin'),
    async (req, res) => {
      try {
        const paymentId = parsePositiveInt(req.params.paymentId, 'payment id');

        const result = await withTransactionFn(async (client) => {
          const { rows: payRows } = await client.query(
            `SELECT id, customer_id, amount, method, note, shift_id, created_by, created_at, voided_at, voided_by
             FROM customer_payments
             WHERE id = $1 FOR UPDATE`,
            [paymentId]
          );
          if (payRows.length === 0) {
            throw new HttpError(404, 'Payment not found');
          }
          const existing = payRows[0];

          if (existing.voided_at !== null) {
            throw new HttpError(400, 'Payment is already voided');
          }

          const { rows: openRows } = await client.query(
            "SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1"
          );
          const openShift = openRows[0] || null;
          if (!openShift || openShift.id !== existing.shift_id) {
            throw new HttpError(400, 'Payment belongs to a closed shift');
          }

          const { rows: updatedRows } = await client.query(
            `UPDATE customer_payments
             SET voided_at = now(), voided_by = $1
             WHERE id = $2
             RETURNING id, customer_id, amount, method, note, shift_id, created_by, created_at, voided_at, voided_by`,
            [req.user.id, paymentId]
          );
          const updatedPayment = {
            ...updatedRows[0],
            amount: toNumber(updatedRows[0].amount),
          };
          const summary = await getCustomerBalanceSummaryFn(client, existing.customer_id);

          await writeAuditLogFn(client, {
            userId: req.user.id,
            action: 'customer_payment.void',
            entity: 'customer_payments',
            entityId: paymentId,
            details: {
              customer_id: existing.customer_id,
              amount: updatedPayment.amount,
              method: existing.method,
              shift_id: existing.shift_id,
              balance_after: summary.balance,
            },
          });

          return {
            payment: updatedPayment,
            balance_after: summary.balance,
          };
        });

        return res.json(result);
      } catch (err) {
        return handleRouteError(res, err, 'POST /customers/payments/:paymentId/void');
      }
    }
  );

  return router;
}

export default createCustomersRouter();
