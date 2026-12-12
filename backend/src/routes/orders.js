import { Router } from 'express';
import { query, withTransaction } from '../db.js';
import { getOrCreateOpenShift } from '../utils/shifts.js';
import { getCustomerBalanceSummary } from '../utils/customers.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { wakePrintWorker } from '../printing/worker.js';
import { loadFullOrder, loadFullOrders } from '../services/orders.js';
import {
  getSettings,
  handleRouteError,
  HttpError,
  isValidDateString,
  parsePositiveInt,
  roundMoney,
  toNumber,
  writeAuditLog,
} from '../utils/helpers.js';

// route factory above defines router

const VALID_ORDER_TYPES = ['dine_in', 'takeaway', 'delivery'];
const VALID_ORDER_STATUSES = ['placed', 'completed', 'cancelled'];
const VALID_PAYMENT_METHODS = ['cash', 'card', 'online', 'credit'];
const PATCH_PAYMENT_METHODS = ['cash', 'card', 'online'];
const VALID_PAYMENT_STATUSES = ['paid', 'unpaid', 'refunded'];
const PATCH_PAYMENT_STATUSES = ['paid', 'unpaid'];

function normalizeStatusInput(status) {
  return status === 'pending' ? 'placed' : status;
}

const MAX_ORDER_QTY = 1000;
const MAX_AMOUNT_RECEIVED = 10000000;
const MAX_NOTES_LENGTH = 500;
const MAX_CUSTOMER_NAME_LENGTH = 120;
const MAX_DELIVERY_ADDRESS_LENGTH = 300;
const MAX_TABLE_NO_LENGTH = 20;

function normalizeBoundedText(value, fieldLabel, maxLength) {
  if (value === undefined || value === null) return { value: null };
  if (typeof value !== 'string') {
    return { error: `${fieldLabel} must be a string` };
  }
  const trimmed = value.trim();
  if (!trimmed) return { value: null };
  if (trimmed.length > maxLength) {
    return { error: `${fieldLabel} cannot exceed ${maxLength} characters` };
  }
  return { value: trimmed };
}

function validateOrderRequest(body) {
  if (!body || typeof body !== 'object') {
    return { error: 'Request body must be a JSON object' };
  }

  const {
    order_type,
    table_no = null,
    customer_id = null,
    customer_name = null,
    customer_phone = null,
    delivery_address = null,
    discount = 0,
    notes = null,
    payment_method = null,
    amount_received = null,
    items,
  } = body;

  if (!VALID_ORDER_TYPES.includes(order_type)) {
    return { error: 'order_type must be one of: dine_in, takeaway, delivery' };
  }

  const tableNoRes = normalizeBoundedText(table_no, 'table_no', MAX_TABLE_NO_LENGTH);
  if (tableNoRes.error) return { error: tableNoRes.error };

  const customerNameRes = normalizeBoundedText(customer_name, 'customer_name', MAX_CUSTOMER_NAME_LENGTH);
  if (customerNameRes.error) return { error: customerNameRes.error };

  const deliveryAddressRes = normalizeBoundedText(delivery_address, 'delivery_address', MAX_DELIVERY_ADDRESS_LENGTH);
  if (deliveryAddressRes.error) return { error: deliveryAddressRes.error };

  const orderNotesRes = normalizeBoundedText(notes, 'notes', MAX_NOTES_LENGTH);
  if (orderNotesRes.error) return { error: orderNotesRes.error };

  if (order_type === 'delivery') {
    if (typeof customer_phone !== 'string' || !customer_phone.trim()) {
      return { error: 'Delivery orders require customer_phone' };
    }
    if (!deliveryAddressRes.value) {
      return { error: 'Delivery orders require delivery_address' };
    }
  }

  const normalizedPaymentMethod =
    payment_method === undefined || payment_method === '' ? null : payment_method;
  if (normalizedPaymentMethod !== null && !VALID_PAYMENT_METHODS.includes(normalizedPaymentMethod)) {
    return { error: 'payment_method must be one of: cash, card, online, credit, or null' };
  }

  let normalizedCustomerId = null;
  if (normalizedPaymentMethod === 'credit') {
    const cid = Number(customer_id);
    if (!Number.isInteger(cid) || cid <= 0) {
      return { error: 'customer_id is required for credit orders' };
    }
    normalizedCustomerId = cid;
  } else if (customer_id !== undefined && customer_id !== null && customer_id !== '') {
    return { error: 'customer_id is only allowed for credit orders' };
  }

  const { paid_now, paid_now_method } = body;
  let parsedPaidNow = null;
  let parsedPaidNowMethod = null;
  const hasPaidNow = paid_now !== undefined && paid_now !== null && paid_now !== '';
  const hasPaidNowMethod = paid_now_method !== undefined && paid_now_method !== null && paid_now_method !== '';

  if (hasPaidNow) {
    if (normalizedPaymentMethod !== 'credit') {
      return { error: 'paid_now is only allowed for credit orders' };
    }
    if (typeof paid_now === 'boolean') {
      return { error: 'paid_now must be a positive number' };
    }
    const numPaidNow = Number(paid_now);
    if (!Number.isFinite(numPaidNow) || numPaidNow <= 0) {
      return { error: 'paid_now must be a positive number' };
    }
    if (Math.round(numPaidNow * 100) !== numPaidNow * 100) {
      return { error: 'paid_now can have at most 2 decimal places' };
    }
    parsedPaidNow = roundMoney(numPaidNow);

    if (!hasPaidNowMethod || !['cash', 'card', 'online'].includes(paid_now_method)) {
      return { error: 'paid_now_method must be one of: cash, card, online' };
    }
    parsedPaidNowMethod = paid_now_method;
  } else if (hasPaidNowMethod) {
    return { error: 'paid_now_method is only allowed when paid_now is provided' };
  }

  let parsedAmountReceived;
  try {
    parsedAmountReceived = parseAmountReceived(amount_received);
  } catch (err) {
    return { error: err.message };
  }

  if (typeof discount === 'boolean') {
    return { error: 'discount must be a non-negative number' };
  }
  const rawDiscount = discount === undefined || discount === null || discount === '' ? 0 : Number(discount);
  if (!Number.isFinite(rawDiscount) || rawDiscount < 0) {
    return { error: 'discount must be a non-negative number' };
  }
  if (rawDiscount > 0) {
    return { error: 'Discounts are not allowed' };
  }

  if (!Array.isArray(items) || items.length === 0) {
    return { error: 'items must be a non-empty array' };
  }

  const normalizedItems = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!item || typeof item !== 'object') {
      return { error: `items[${i}] must be an object` };
    }

    const hasVariant = item.variant_id !== undefined && item.variant_id !== null;
    const hasDeal = item.deal_id !== undefined && item.deal_id !== null;
    if (hasVariant === hasDeal) {
      return { error: `items[${i}] must have exactly one of variant_id or deal_id` };
    }

    if (hasVariant && (!Number.isInteger(item.variant_id) || item.variant_id <= 0)) {
      return { error: `items[${i}].variant_id must be a positive integer` };
    }
    if (hasDeal && (!Number.isInteger(item.deal_id) || item.deal_id <= 0)) {
      return { error: `items[${i}].deal_id must be a positive integer` };
    }
    if (!Number.isInteger(item.qty) || item.qty < 1 || item.qty > MAX_ORDER_QTY) {
      return { error: `items[${i}].qty must be an integer between 1 and ${MAX_ORDER_QTY}` };
    }
    const itemNotesRes = normalizeBoundedText(item.notes, `items[${i}].notes`, MAX_NOTES_LENGTH);
    if (itemNotesRes.error) {
      return { error: itemNotesRes.error };
    }

    normalizedItems.push({
      variant_id: hasVariant ? item.variant_id : null,
      deal_id: hasDeal ? item.deal_id : null,
      qty: item.qty,
      notes: itemNotesRes.value,
    });
  }

  return {
    data: {
      order_type,
      table_no: tableNoRes.value,
      customer_id: normalizedCustomerId,
      customer_name: customerNameRes.value,
      customer_phone: typeof customer_phone === 'string' && customer_phone.trim() ? customer_phone.trim() : null,
      delivery_address: deliveryAddressRes.value,
      discount: roundMoney(rawDiscount),
      notes: orderNotesRes.value,
      payment_method: normalizedPaymentMethod,
      paid_now: parsedPaidNow,
      paid_now_method: parsedPaidNowMethod,
      amount_received: parsedAmountReceived,
      items: normalizedItems,
    },
  };
}

// amount_received: cash handed over by the customer (for "Cash Received" / "Change" on the receipt).
// Returns null when not given; throws 400 when it is not a valid non-negative number up to MAX_AMOUNT_RECEIVED.
function parseAmountReceived(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'boolean') {
    throw new HttpError(400, 'amount_received must be a non-negative number');
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    throw new HttpError(400, 'amount_received must be a non-negative number');
  }
  if (num > MAX_AMOUNT_RECEIVED) {
    throw new HttpError(400, `amount_received cannot exceed ${MAX_AMOUNT_RECEIVED}`);
  }
  return roundMoney(num);
}

// Kept only for paid cash orders, and never less than the total. Card, online and unpaid -> null.
function resolveAmountReceived(amountReceived, paymentMethod, paymentStatus, total) {
  if (paymentMethod !== 'cash' || paymentStatus !== 'paid' || amountReceived === null) {
    return null;
  }
  if (amountReceived < total) {
    throw new HttpError(400, 'amount_received cannot be less than the order total');
  }
  return amountReceived;
}

export function createOrdersRouter({
  queryFn = query,
  withTransactionFn = withTransaction,
  getOrCreateOpenShiftFn = getOrCreateOpenShift,
  getCustomerBalanceSummaryFn = getCustomerBalanceSummary,
  requireAuthMw = requireAuth,
  requireRoleMw = requireRole,
  wakePrintWorkerFn = wakePrintWorker,
  loadFullOrderFn = loadFullOrder,
  loadFullOrdersFn = loadFullOrders,
  getSettingsFn = getSettings,
  writeAuditLogFn = writeAuditLog,
} = {}) {
  const router = Router();

router.post('/orders', requireAuthMw, requireRoleMw('admin', 'cashier'), async (req, res) => {
  const { error, data } = validateOrderRequest(req.body);
  if (error) {
    return res.status(400).json({ error });
  }

  try {
    const createdOrder = await withTransactionFn(async (client) => {
      // Resolve every item from DB so prices and availability are never trusted from the client
      const resolvedItems = [];

      for (const item of data.items) {
        if (item.variant_id !== null) {
          const { rows } = await client.query(
            `SELECT v.id, v.variant_name, v.price, v.is_available AS variant_available,
                    mi.name_en, mi.is_available AS item_available, mi.is_archived
             FROM menu_item_variants v
             JOIN menu_items mi ON mi.id = v.menu_item_id
             WHERE v.id = $1`,
            [item.variant_id]
          );

          const variant = rows[0];
          if (!variant) {
            throw new HttpError(400, `Variant ${item.variant_id} not found`);
          }
          if (variant.is_archived || !variant.item_available || !variant.variant_available) {
            throw new HttpError(400, `${variant.name_en} (${variant.variant_name}) is unavailable`);
          }
          if (variant.price === null) {
            throw new HttpError(400, `${variant.name_en} (${variant.variant_name}) has no price set`);
          }

          resolvedItems.push({
            variant_id: variant.id,
            deal_id: null,
            item_name: variant.name_en,
            variant_name: variant.variant_name,
            qty: item.qty,
            unit_price: toNumber(variant.price),
            notes: item.notes,
          });
        } else {
          const { rows } = await client.query(
            `SELECT id, name, price, is_available
             FROM deals
             WHERE id = $1`,
            [item.deal_id]
          );

          const deal = rows[0];
          if (!deal) {
            throw new HttpError(400, `Deal ${item.deal_id} not found`);
          }
          if (!deal.is_available) {
            throw new HttpError(400, `${deal.name} is unavailable`);
          }
          if (deal.price === null) {
            throw new HttpError(400, `${deal.name} has no price set`);
          }

          resolvedItems.push({
            variant_id: null,
            deal_id: deal.id,
            item_name: deal.name,
            variant_name: null,
            qty: item.qty,
            unit_price: toNumber(deal.price),
            notes: item.notes,
          });
        }
      }

      const subtotal = roundMoney(
        resolvedItems.reduce((sum, item) => sum + item.qty * item.unit_price, 0)
      );

      if (data.discount > subtotal) {
        throw new HttpError(400, 'discount cannot exceed subtotal');
      }

      const settings = await getSettingsFn(client);
      if (data.payment_method === 'credit' && settings.allow_credit !== 'true') {
        throw new HttpError(400, 'Udhar (credit) is turned off');
      }
      const taxPercent = toNumber(settings.tax_percent) ?? 0;
      const serviceChargePercent = toNumber(settings.service_charge_percent) ?? 0;
      const deliveryChargeRate = toNumber(settings.delivery_charge) ?? 0;

      const taxable = roundMoney(subtotal - data.discount);
      const taxAmount = roundMoney((taxable * taxPercent) / 100);
      const serviceCharge =
        data.order_type === 'dine_in' ? roundMoney((taxable * serviceChargePercent) / 100) : 0;
      const deliveryCharge = data.order_type === 'delivery' ? roundMoney(deliveryChargeRate) : 0;
      const total = roundMoney(taxable + taxAmount + serviceCharge + deliveryCharge);

      if (data.paid_now !== null && data.paid_now >= total) {
        throw new HttpError(400, 'paid_now must be less than the order total; use a normal paid order');
      }

      let creditCustomer = null;
      let creditBalanceBefore = 0;
      let creditBalanceAfter = null;
      if (data.payment_method === 'credit') {
        const { rows: custRows } = await client.query(
          `SELECT id, name, phone, credit_limit, is_active
           FROM customers
           WHERE id = $1
           FOR UPDATE`,
          [data.customer_id]
        );
        if (custRows.length === 0) {
          throw new HttpError(400, 'Customer not found');
        }
        creditCustomer = custRows[0];
        if (!creditCustomer.is_active) {
          throw new HttpError(400, 'Customer account is inactive');
        }

        const balSummary = await getCustomerBalanceSummaryFn(client, creditCustomer.id);
        creditBalanceBefore = balSummary.balance;
        creditBalanceAfter = roundMoney(creditBalanceBefore + total - (data.paid_now || 0));
        const creditLimit =
          creditCustomer.credit_limit === null ? null : toNumber(creditCustomer.credit_limit);
        if (creditLimit !== null && creditLimit > 0 && creditBalanceAfter > creditLimit) {
          throw new HttpError(
            400,
            `Credit limit exceeded for ${creditCustomer.name} (limit: Rs ${creditLimit}, balance: Rs ${creditBalanceBefore}, order total: Rs ${total})`
          );
        }
      }

      const { rows: counterRows } = await client.query(
        'SELECT next_order_no(CURRENT_DATE) AS order_no'
      );
      const orderNo = counterRows[0].order_no;
      const paymentStatus =
        data.payment_method && data.payment_method !== 'credit' ? 'paid' : 'unpaid';
      const amountReceived = resolveAmountReceived(
        data.amount_received,
        data.payment_method,
        paymentStatus,
        total
      );

      // Stamp the order with the currently open shift (auto-open one if none exists)
      const shiftId = await getOrCreateOpenShiftFn(client, req.user.id);

      const { rows: orderRows } = await client.query(
        `INSERT INTO orders (
           order_date, order_no, order_type, table_no, customer_id, customer_name, customer_phone,
           delivery_address, subtotal, discount, tax_percent, tax_amount, service_charge,
           delivery_charge, total, payment_method, payment_status, notes, created_by,
           amount_received, shift_id, customer_balance_after
         )
         VALUES (
           CURRENT_DATE, $1, $2, $3, $4, $5, $6,
           $7, $8, $9, $10, $11, $12,
           $13, $14, $15, $16, $17, $18,
           $19, $20, $21
         )
         RETURNING id`,
        [
          orderNo,
          data.order_type,
          data.table_no,
          data.customer_id,
          data.customer_name,
          data.customer_phone,
          data.delivery_address,
          subtotal,
          data.discount,
          taxPercent,
          taxAmount,
          serviceCharge,
          deliveryCharge,
          total,
          data.payment_method,
          paymentStatus,
          data.notes,
          req.user.id,
          amountReceived,
          shiftId,
          creditBalanceAfter,
        ]
      );

      const orderId = orderRows[0].id;

      if (data.payment_method === 'credit' && data.paid_now > 0) {
        await client.query(
          `INSERT INTO customer_payments (customer_id, amount, method, note, shift_id, created_by, order_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            creditCustomer.id,
            data.paid_now,
            data.paid_now_method,
            `Paid at order #${orderNo}`,
            shiftId,
            req.user.id,
            orderId,
          ]
        );
      }

      for (const item of resolvedItems) {
        await client.query(
          `INSERT INTO order_items (
             order_id, variant_id, deal_id, item_name, variant_name, qty, unit_price, notes
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            orderId,
            item.variant_id,
            item.deal_id,
            item.item_name,
            item.variant_name,
            item.qty,
            item.unit_price,
            item.notes,
          ]
        );
      }

      const autoPrint = settings.auto_print !== 'false';
      if (autoPrint) {
        // Enqueue both slips in the same transaction when auto_print is enabled
        await client.query(
          `INSERT INTO print_jobs (order_id, printer, status)
           VALUES ($1, 'cashier', 'pending'), ($1, 'kitchen', 'pending')`,
          [orderId]
        );
      }

      if (data.payment_method === 'credit' && creditCustomer) {
        await writeAuditLogFn(client, {
          userId: req.user.id,
          action: 'order.credit',
          entity: 'orders',
          entityId: orderId,
          details: {
            order_no: orderNo,
            customer_id: creditCustomer.id,
            customer_name: creditCustomer.name,
            total,
            paid_now: data.paid_now || 0,
            paid_now_method: data.paid_now_method || null,
            balance_before: creditBalanceBefore,
            balance_after: creditBalanceAfter,
          },
        });
      }

      const fullOrder = await loadFullOrderFn(client, orderId);
      return { order: fullOrder, autoPrint };
    });

    if (createdOrder.autoPrint) {
      wakePrintWorkerFn();
    }
    return res.status(201).json({
      ...createdOrder.order,
      printing: createdOrder.autoPrint ? 'auto' : 'manual',
    });
  } catch (err) {
    return handleRouteError(res, err, 'POST /orders');
  }
});

function parseOptionalDateFilter(value, label) {
  if (value === undefined || value === '') return null;
  const str = String(value);
  if (!isValidDateString(str)) {
    throw new HttpError(400, `${label} must be a valid YYYY-MM-DD date`);
  }
  return str;
}

router.get('/orders', requireAuthMw, requireRoleMw('admin', 'cashier'), async (req, res) => {
  try {
    const {
      date,
      from,
      to,
      status,
      type,
      payment_status,
      payment_method,
      cashier_id,
      limit,
    } = req.query;

    const filterDate = parseOptionalDateFilter(date, 'date');
    const filterFrom = parseOptionalDateFilter(from, 'from');
    const filterTo = parseOptionalDateFilter(to, 'to');

    if (filterFrom && filterTo && filterFrom > filterTo) {
      throw new HttpError(400, 'from date cannot be after to date');
    }

    let filterStatus = null;
    if (status !== undefined && status !== '') {
      const normalized = normalizeStatusInput(String(status));
      if (!VALID_ORDER_STATUSES.includes(normalized)) {
        throw new HttpError(400, 'status must be one of: placed, pending, completed, cancelled');
      }
      filterStatus = normalized;
    }

    let filterType = null;
    if (type !== undefined && type !== '') {
      if (!VALID_ORDER_TYPES.includes(String(type))) {
        throw new HttpError(400, 'type must be one of: dine_in, takeaway, delivery');
      }
      filterType = String(type);
    }

    let filterPaymentStatus = null;
    if (payment_status !== undefined && payment_status !== '') {
      if (!VALID_PAYMENT_STATUSES.includes(String(payment_status))) {
        throw new HttpError(400, 'payment_status must be one of: paid, unpaid, refunded');
      }
      filterPaymentStatus = String(payment_status);
    }

    let filterPaymentMethod = null;
    let methodRequiresUnpaid = false;
    if (payment_method !== undefined && payment_method !== '') {
      const rawMethod = String(payment_method);
      if (rawMethod === 'unpaid') {
        methodRequiresUnpaid = true;
      } else if (VALID_PAYMENT_METHODS.includes(rawMethod)) {
        filterPaymentMethod = rawMethod;
      } else {
        throw new HttpError(400, 'payment_method must be one of: cash, card, online, credit, unpaid');
      }
    }

    let filterCashierId = null;
    if (cashier_id !== undefined && cashier_id !== '') {
      filterCashierId = parsePositiveInt(cashier_id, 'cashier_id');
    }

    const defaultLimit = filterFrom || filterTo ? 5000 : 200;
    let queryLimit = defaultLimit;
    if (limit !== undefined && limit !== '') {
      queryLimit = parsePositiveInt(limit, 'limit');
      if (queryLimit > 5000) {
        throw new HttpError(400, 'limit cannot exceed 5000');
      }
    }

    const conditions = [];
    const params = [];

    if (filterDate) {
      params.push(filterDate);
      conditions.push(`order_date = $${params.length}::date`);
    }
    if (filterFrom) {
      params.push(filterFrom);
      conditions.push(`order_date >= $${params.length}::date`);
    }
    if (filterTo) {
      params.push(filterTo);
      conditions.push(`order_date <= $${params.length}::date`);
    }
    if (filterStatus) {
      params.push(filterStatus);
      conditions.push(`status = $${params.length}`);
    }
    if (filterType) {
      params.push(filterType);
      conditions.push(`order_type = $${params.length}`);
    }
    if (filterPaymentStatus) {
      params.push(filterPaymentStatus);
      conditions.push(`payment_status = $${params.length}`);
    }
    if (methodRequiresUnpaid) {
      conditions.push(`payment_status = 'unpaid'`);
    } else if (filterPaymentMethod) {
      params.push(filterPaymentMethod);
      conditions.push(`payment_method = $${params.length}`);
    }
    if (filterCashierId !== null) {
      params.push(filterCashierId);
      conditions.push(`created_by = $${params.length}`);
    }

    params.push(queryLimit);
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const { rows } = await queryFn(
      `SELECT id
       FROM orders
       ${whereClause}
       ORDER BY created_at DESC, order_no DESC, id DESC
       LIMIT $${params.length}`,
      params
    );

    const orders = await loadFullOrdersFn({ query: queryFn }, rows.map((r) => r.id));
    return res.json(orders);
  } catch (err) {
    return handleRouteError(res, err, 'GET /orders');
  }
});

router.get('/orders/:id', requireAuthMw, requireRoleMw('admin', 'cashier'), async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'order id');
    const order = await loadFullOrderFn({ query: queryFn }, id);
    if (!order) {
      throw new HttpError(404, 'Order not found');
    }
    return res.json(order);
  } catch (err) {
    return handleRouteError(res, err, 'GET /orders/:id');
  }
});

router.patch('/orders/:id/status', requireAuthMw, requireRoleMw('admin', 'cashier'), async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'order id');
    const rawStatus = req.body?.status;
    const nextStatus = normalizeStatusInput(rawStatus);

    if (!VALID_ORDER_STATUSES.includes(nextStatus)) {
      throw new HttpError(400, 'status must be one of: placed, pending, completed, cancelled');
    }

    if (nextStatus === 'cancelled' && req.user.role !== 'admin') {
      throw new HttpError(403, 'Only admin can cancel an order');
    }

    let cancelReason = null;
    if (nextStatus === 'cancelled' && req.body?.reason !== undefined && req.body?.reason !== null) {
      if (typeof req.body.reason !== 'string') {
        throw new HttpError(400, 'reason must be a string');
      }
      const trimmed = req.body.reason.trim();
      if (trimmed.length > 200) {
        throw new HttpError(400, 'reason cannot exceed 200 characters');
      }
      cancelReason = trimmed || null;
    }

    const result = await withTransactionFn(async (client) => {
      const { rows } = await client.query(
        'SELECT id, status, payment_status FROM orders WHERE id = $1 FOR UPDATE',
        [id]
      );
      if (rows.length === 0) {
        throw new HttpError(404, 'Order not found');
      }
      const existing = rows[0];

      if (existing.status === 'cancelled') {
        throw new HttpError(400, 'Cancelled order cannot be changed');
      }

      if (nextStatus === 'cancelled') {
        const cancelledShiftId = await getOrCreateOpenShiftFn(client, req.user.id);
        await client.query(
          `UPDATE orders
           SET status = $1,
               cancelled_at = now(),
               cancelled_shift_id = $2,
               cancellation_reason = COALESCE($3, cancellation_reason)
           WHERE id = $4`,
          [nextStatus, cancelledShiftId, cancelReason, id]
        );
      } else {
        await client.query('UPDATE orders SET status = $1 WHERE id = $2', [nextStatus, id]);
      }

      let kitchenCancelSlipQueued = false;
      let creditAdvanceRefunded = 0;
      if (nextStatus === 'cancelled') {
        if (existing.payment_method === 'credit') {
          const { rows: linkedPayments } = await client.query(
            `SELECT id, amount, method, shift_id
             FROM customer_payments
             WHERE order_id = $1 AND voided_at IS NULL
             FOR UPDATE`,
            [id]
          );
          if (linkedPayments.length > 0) {
            await client.query(
              `UPDATE customer_payments
               SET voided_at = now(), voided_by = $1
               WHERE order_id = $2 AND voided_at IS NULL`,
              [req.user.id, id]
            );
            creditAdvanceRefunded = roundMoney(
              linkedPayments.reduce((sum, p) => sum + (toNumber(p.amount) || 0), 0)
            );
          }
        }
        const { rows: kitchenPrintedRows } = await client.query(
          `SELECT 1 FROM print_jobs
           WHERE order_id = $1 AND printer = 'kitchen' AND job_type = 'order' AND status IN ('printed', 'printing')
           LIMIT 1`,
          [id]
        );
        kitchenCancelSlipQueued = kitchenPrintedRows.length > 0;

        // Leave jobs already 'printing' or 'printed' alone; only cancel queued/failed order jobs
        await client.query(
          `UPDATE print_jobs
           SET status = 'cancelled', last_error = 'order cancelled'
           WHERE order_id = $1 AND job_type = 'order' AND status IN ('pending', 'failed')`,
          [id]
        );

        if (kitchenCancelSlipQueued) {
          await client.query(
            `INSERT INTO print_jobs (order_id, printer, job_type, status)
             VALUES ($1, 'kitchen', 'cancel', 'pending')`,
            [id]
          );
        }
      }

      await writeAuditLogFn(client, {
        userId: req.user.id,
        action: 'order.status',
        entity: 'orders',
        entityId: id,
        details:
          nextStatus === 'cancelled'
            ? { from: existing.status, to: nextStatus, reason: cancelReason }
            : { from: existing.status, to: nextStatus },
      });

      const order = await loadFullOrderFn(client, id);
      return {
        order,
        wasCancelled: nextStatus === 'cancelled',
        wasPaid: existing.payment_status === 'paid',
        kitchenCancelSlipQueued,
        creditAdvanceRefunded,
      };
    });

    if (result.wasCancelled) {
      if (result.kitchenCancelSlipQueued) {
        wakePrintWorkerFn();
      }
      return res.json({
        ...result.order,
        was_paid: result.wasPaid,
        kitchen_cancel_slip_queued: result.kitchenCancelSlipQueued,
        credit_advance_refunded: result.creditAdvanceRefunded,
      });
    }

    return res.json(result.order);
  } catch (err) {
    return handleRouteError(res, err, 'PATCH /orders/:id/status');
  }
});

router.patch('/orders/:id/payment', requireAuthMw, requireRoleMw('admin', 'cashier'), async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id, 'order id');
    const { payment_method, payment_status, amount_received } = req.body || {};
    const amountReceivedInput = parseAmountReceived(amount_received);

    if (payment_method === undefined && payment_status === undefined && amount_received === undefined) {
      throw new HttpError(400, 'payment_method, payment_status or amount_received is required');
    }

    let nextMethodInput;
    if (payment_method !== undefined) {
      nextMethodInput = payment_method === '' ? null : payment_method;
      if (nextMethodInput === 'credit') {
        throw new HttpError(400, 'Cannot switch an order to credit through this endpoint');
      }
      if (nextMethodInput !== null && !PATCH_PAYMENT_METHODS.includes(nextMethodInput)) {
        throw new HttpError(400, 'payment_method must be one of: cash, card, online, or null');
      }
    }

    if (payment_status !== undefined && !PATCH_PAYMENT_STATUSES.includes(payment_status)) {
      throw new HttpError(400, 'payment_status must be one of: paid, unpaid');
    }

    const updated = await withTransactionFn(async (client) => {
      const { rows } = await client.query(
        `SELECT id, status, payment_method, payment_status, total, amount_received
         FROM orders WHERE id = $1 FOR UPDATE`,
        [id]
      );
      if (rows.length === 0) {
        throw new HttpError(404, 'Order not found');
      }
      const existing = rows[0];

      if (existing.status === 'cancelled') {
        throw new HttpError(400, 'Cannot change payment of a cancelled order');
      }
      if (existing.payment_method === 'credit') {
        throw new HttpError(400, 'Credit orders are settled through customer payments');
      }

      const nextMethod = payment_method !== undefined ? nextMethodInput : existing.payment_method;
      const nextStatus = payment_status !== undefined ? payment_status : existing.payment_status;

      if (req.user.role === 'cashier') {
        if (existing.payment_status !== 'unpaid') {
          throw new HttpError(403, 'Only admin can modify a paid order');
        }
        if (nextStatus !== 'paid') {
          throw new HttpError(403, 'Cashier can only mark an unpaid order as paid');
        }
      }

      if (nextStatus === 'paid' && !nextMethod) {
        throw new HttpError(400, 'payment_method is required when payment_status is paid');
      }

      // Keep the earlier cash amount unless a new one is sent; cleared when not paid cash
      const existingAmount =
        existing.amount_received === null ? null : toNumber(existing.amount_received);
      const nextAmountReceived = resolveAmountReceived(
        amount_received !== undefined ? amountReceivedInput : existingAmount,
        nextMethod,
        nextStatus,
        toNumber(existing.total)
      );

      await client.query(
        'UPDATE orders SET payment_method = $1, payment_status = $2, amount_received = $3 WHERE id = $4',
        [nextMethod, nextStatus, nextAmountReceived, id]
      );

      await writeAuditLogFn(client, {
        userId: req.user.id,
        action: 'order.payment',
        entity: 'orders',
        entityId: id,
        details: {
          old: {
            payment_method: existing.payment_method,
            payment_status: existing.payment_status,
            amount_received: existingAmount,
          },
          new: {
            payment_method: nextMethod,
            payment_status: nextStatus,
            amount_received: nextAmountReceived,
          },
        },
      });

      return loadFullOrderFn(client, id);
    });

    return res.json(updated);
  } catch (err) {
    return handleRouteError(res, err, 'PATCH /orders/:id/payment');
  }
});

router.post('/orders/:id/print', requireAuthMw, requireRoleMw('admin', 'cashier'), async (req, res) => {
  try {
    const orderId = parsePositiveInt(req.params.id, 'order id');
    const { target } = req.body || {};
    if (target !== 'receipt' && target !== 'kitchen') {
      throw new HttpError(400, 'target must be receipt or kitchen');
    }
    const printer = target === 'receipt' ? 'cashier' : 'kitchen';

    const result = await withTransactionFn(async (client) => {
      const { rows: orderRows } = await client.query(
        'SELECT id, order_no, status FROM orders WHERE id = $1 FOR UPDATE',
        [orderId]
      );
      if (orderRows.length === 0) {
        throw new HttpError(404, 'Order not found');
      }
      const order = orderRows[0];
      if (order.status === 'cancelled') {
        throw new HttpError(400, 'Cancelled orders cannot be printed');
      }

      const { rows: existingActive } = await client.query(
        `SELECT * FROM print_jobs
         WHERE order_id = $1 AND printer = $2 AND job_type = 'order' AND status IN ('pending', 'printing')
         ORDER BY id DESC LIMIT 1`,
        [orderId, printer]
      );
      if (existingActive.length > 0) {
        return {
          statusCode: 200,
          shouldWake: false,
          payload: {
            ...existingActive[0],
            order_no: order.order_no,
            message: 'already queued',
          },
        };
      }

      const { rows: printedRows } = await client.query(
        `SELECT 1 FROM print_jobs
         WHERE order_id = $1 AND printer = $2 AND job_type = 'order' AND status = 'printed'
         LIMIT 1`,
        [orderId, printer]
      );
      const isReprint = printedRows.length > 0;

      const { rows: inserted } = await client.query(
        `INSERT INTO print_jobs (order_id, printer, job_type, is_reprint, status)
         VALUES ($1, $2, 'order', $3, 'pending')
         RETURNING *`,
        [orderId, printer, isReprint]
      );

      await writeAuditLogFn(client, {
        userId: req.user.id,
        action: 'order.print',
        entity: 'orders',
        entityId: orderId,
        details: { target, printer, is_reprint: isReprint, order_no: order.order_no },
      });

      return {
        statusCode: 201,
        shouldWake: true,
        payload: {
          ...inserted[0],
          order_no: order.order_no,
        },
      };
    });

    if (result.shouldWake) {
      wakePrintWorkerFn();
    }
    return res.status(result.statusCode).json(result.payload);
  } catch (err) {
    return handleRouteError(res, err, 'POST /orders/:id/print');
  }
});

router.post('/orders/:id/reprint', requireAuthMw, requireRoleMw('admin', 'cashier'), async (req, res) => {
  try {
    const orderId = parsePositiveInt(req.params.id, 'order id');
    const { printer } = req.body || {};
    const hasPrinter = printer !== undefined && printer !== null && printer !== '';
    if (hasPrinter && !['cashier', 'kitchen'].includes(printer)) {
      throw new HttpError(400, 'printer must be cashier or kitchen');
    }

    const printers = hasPrinter ? [printer] : ['cashier', 'kitchen'];

    const result = await withTransactionFn(async (client) => {
      const { rows: orderRows } = await client.query(
        'SELECT id, order_no FROM orders WHERE id = $1',
        [orderId]
      );
      if (orderRows.length === 0) {
        throw new HttpError(404, 'Order not found');
      }

      const { rows: jobs } = await client.query(
        `INSERT INTO print_jobs (order_id, printer, is_reprint, status)
         SELECT $1, p, TRUE, 'pending'
         FROM unnest($2::text[]) AS p
         RETURNING *`,
        [orderId, printers]
      );

      await writeAuditLogFn(client, {
        userId: req.user.id,
        action: 'order.reprint',
        entity: 'orders',
        entityId: orderId,
        details: { printers, order_no: orderRows[0].order_no },
      });

      if (hasPrinter) {
        const job = jobs[0];
        return {
          id: job.id,
          order_id: job.order_id,
          order_no: orderRows[0].order_no,
          printer: job.printer,
          is_reprint: job.is_reprint,
          status: job.status,
          retries: job.retries,
          last_error: job.last_error,
          created_at: job.created_at,
          printed_at: job.printed_at,
        };
      }

      return { ok: true, order_id: orderId, jobs };
    });

    wakePrintWorkerFn();
    return res.status(201).json(result);
  } catch (err) {
    return handleRouteError(res, err, 'POST /orders/:id/reprint');
  }
});

  return router;
}

export default createOrdersRouter();
