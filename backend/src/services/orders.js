import { roundMoney, toNumber } from '../utils/helpers.js';

/**
 * Loads full orders with items and print_jobs in 3 batch queries (no N+1),
 * preserving the caller-provided orderIds sequence.
 */
export async function loadFullOrders(client, orderIds) {
  if (!orderIds || orderIds.length === 0) return [];

  // Run sequentially so a single transaction PoolClient is never queried concurrently
  const ordersRes = await client.query(
    `SELECT o.id, to_char(o.order_date, 'YYYY-MM-DD') AS order_date, o.order_no, o.serial_no, o.order_type,
            o.table_no, o.customer_id, COALESCE(c.name, o.customer_name) AS customer_name,
            o.customer_phone, o.delivery_address, o.status,
            o.subtotal, o.discount, o.tax_percent, o.tax_amount, o.service_charge,
            o.delivery_charge, o.total, o.payment_method, o.payment_status, o.amount_received, o.notes,
            o.cancellation_reason, o.cancelled_at, o.cancelled_shift_id, o.shift_id,
            o.customer_balance_after, o.created_by, u.name AS cashier_name, o.created_at
     FROM orders o
     LEFT JOIN users u ON u.id = o.created_by
     LEFT JOIN customers c ON c.id = o.customer_id
     WHERE o.id = ANY($1::int[])`,
    [orderIds]
  );

  const itemsRes = await client.query(
    `SELECT order_id, variant_id, deal_id, item_name, variant_name,
            qty, unit_price, line_total, notes
     FROM order_items
     WHERE order_id = ANY($1::int[])
     ORDER BY id ASC`,
    [orderIds]
  );

  const jobsRes = await client.query(
    `SELECT id, order_id, printer, job_type, is_reprint, status, retries, last_error, created_at, printed_at
     FROM print_jobs
     WHERE order_id = ANY($1::int[])
     ORDER BY id DESC`,
    [orderIds]
  );

  const creditOrderIds = ordersRes.rows
    .filter((o) => o.payment_method === 'credit')
    .map((o) => o.id);
  const creditCustomerIds = [
    ...new Set(
      ordersRes.rows
        .filter((o) => o.payment_method === 'credit' && o.customer_id)
        .map((o) => o.customer_id)
    ),
  ];

  const paidNowByOrder = new Map();
  if (creditOrderIds.length > 0) {
    const paidNowRes = await client.query(
      `SELECT order_id, COALESCE(SUM(amount), 0) AS paid_now
       FROM customer_payments
       WHERE order_id = ANY($1::int[]) AND voided_at IS NULL
       GROUP BY order_id`,
      [creditOrderIds]
    );
    for (const r of paidNowRes.rows) {
      paidNowByOrder.set(r.order_id, roundMoney(toNumber(r.paid_now) || 0));
    }
  }

  const liveBalanceByCustomer = new Map();
  if (creditCustomerIds.length > 0) {
    const balRes = await client.query(
      `SELECT c.id,
              COALESCE(o_agg.credit_orders_total, 0) - COALESCE(p_agg.payments_total, 0) AS balance
       FROM customers c
       LEFT JOIN (
         SELECT customer_id, SUM(total) AS credit_orders_total
         FROM orders
         WHERE payment_method = 'credit' AND status <> 'cancelled' AND customer_id = ANY($1::int[])
         GROUP BY customer_id
       ) o_agg ON o_agg.customer_id = c.id
       LEFT JOIN (
         SELECT customer_id, SUM(amount) AS payments_total
         FROM customer_payments
         WHERE voided_at IS NULL AND customer_id = ANY($1::int[])
         GROUP BY customer_id
       ) p_agg ON p_agg.customer_id = c.id
       WHERE c.id = ANY($1::int[])`,
      [creditCustomerIds]
    );
    for (const r of balRes.rows) {
      liveBalanceByCustomer.set(r.id, roundMoney(toNumber(r.balance) || 0));
    }
  }

  const itemsByOrder = new Map();
  for (const row of itemsRes.rows) {
    if (!itemsByOrder.has(row.order_id)) itemsByOrder.set(row.order_id, []);
    itemsByOrder.get(row.order_id).push({
      variant_id: row.variant_id,
      deal_id: row.deal_id,
      item_name: row.item_name,
      variant_name: row.variant_name,
      qty: row.qty,
      unit_price: toNumber(row.unit_price),
      line_total: toNumber(row.line_total),
      notes: row.notes,
    });
  }

  const jobsByOrder = new Map();
  for (const row of jobsRes.rows) {
    if (!jobsByOrder.has(row.order_id)) jobsByOrder.set(row.order_id, []);
    jobsByOrder.get(row.order_id).push({ ...row });
  }

  const mapJobStatus = (jobs, printerName) => {
    const latest = jobs.find(
      (j) => j.printer === printerName && (j.job_type || 'order') === 'order' && j.status !== 'cancelled'
    );
    if (!latest) return 'not_printed';
    if (latest.status === 'pending') return 'queued';
    if (latest.status === 'printing') return 'printing';
    if (latest.status === 'printed') return 'printed';
    if (latest.status === 'failed') return 'failed';
    return 'not_printed';
  };

  const orderMap = new Map();
  for (const order of ordersRes.rows) {
    const jobs = (jobsByOrder.get(order.id) || []).map((j) => ({
      ...j,
      order_no: order.order_no,
      serial_no: order.serial_no,
    }));
    const printStatus = {
      receipt: mapJobStatus(jobs, 'cashier'),
      kitchen: mapJobStatus(jobs, 'kitchen'),
    };

    const isCredit = order.payment_method === 'credit';
    const orderTotal = toNumber(order.total);
    const creditPaidNow = isCredit ? (paidNowByOrder.get(order.id) ?? 0) : 0;
    const creditBalanceDue = isCredit ? roundMoney(orderTotal - creditPaidNow) : 0;
    const customerBalanceAfter =
      isCredit && order.customer_balance_after !== null && order.customer_balance_after !== undefined
        ? toNumber(order.customer_balance_after)
        : null;
    const customerBalanceCurrent =
      isCredit && order.customer_id ? (liveBalanceByCustomer.get(order.customer_id) ?? 0) : null;

    orderMap.set(order.id, {
      id: order.id,
      order_date: order.order_date,
      order_no: order.order_no,
      serial_no: order.serial_no,
      order_type: order.order_type,
      table_no: order.table_no,
      customer_id: order.customer_id ?? null,
      customer_name: order.customer_name,
      customer_phone: order.customer_phone,
      delivery_address: order.delivery_address,
      status: order.status,
      subtotal: toNumber(order.subtotal),
      discount: toNumber(order.discount),
      tax_percent: toNumber(order.tax_percent),
      tax_amount: toNumber(order.tax_amount),
      service_charge: toNumber(order.service_charge),
      delivery_charge: toNumber(order.delivery_charge),
      total: toNumber(order.total),
      payment_method: order.payment_method,
      payment_status: order.payment_status,
      amount_received: order.amount_received === null ? null : toNumber(order.amount_received),
      credit_paid_now: creditPaidNow,
      credit_balance_due: creditBalanceDue,
      customer_balance_after: customerBalanceAfter,
      customer_balance_current: customerBalanceCurrent,
      notes: order.notes,
      cancellation_reason: order.cancellation_reason ?? null,
      cancelled_at: order.cancelled_at ?? null,
      cancelled_shift_id: order.cancelled_shift_id ?? null,
      shift_id: order.shift_id ?? null,
      created_by: order.created_by ?? null,
      cashier_name: order.cashier_name ?? null,
      created_at: order.created_at,
      print_status: printStatus,
      items: itemsByOrder.get(order.id) || [],
      print_jobs: jobs,
    });
  }

  return orderIds.map((id) => orderMap.get(id)).filter(Boolean);
}

export async function loadFullOrder(client, orderId) {
  const [order] = await loadFullOrders(client, [orderId]);
  return order || null;
}
