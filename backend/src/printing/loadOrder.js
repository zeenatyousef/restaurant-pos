import { query } from '../db.js';
import { toNumber } from '../utils/helpers.js';

/**
 * Loads an order formatted like frontend/src/mock/orders.json,
 * with `name_print` and `deal_items` attached for receipt/kitchen templates.
 */
export async function getOrderForPrint(orderId) {
  const { rows: orderRows } = await query(
    `SELECT o.id, to_char(o.order_date, 'YYYY-MM-DD') AS order_date, o.order_no, o.serial_no, o.order_type,
            o.table_no, o.customer_id, COALESCE(c.name, o.customer_name) AS customer_name,
            o.customer_phone, o.delivery_address, o.status,
            o.subtotal, o.discount, o.tax_percent, o.tax_amount, o.service_charge,
            o.delivery_charge, o.total, o.payment_method, o.payment_status, o.amount_received, o.notes,
            o.cancellation_reason,
            o.created_by, u.name AS cashier_name, o.created_at
     FROM orders o
     LEFT JOIN users u ON u.id = o.created_by
     LEFT JOIN customers c ON c.id = o.customer_id
     WHERE o.id = $1`,
    [orderId]
  );

  const order = orderRows[0];
  if (!order) return null;

  const { rows: itemRows } = await query(
    `SELECT oi.variant_id, oi.deal_id, oi.item_name, oi.variant_name,
            oi.qty, oi.unit_price, oi.line_total, oi.notes,
            COALESCE(mi.name_print, oi.item_name) AS name_print
     FROM order_items oi
     LEFT JOIN menu_item_variants v ON v.id = oi.variant_id
     LEFT JOIN menu_items mi ON mi.id = v.menu_item_id
     WHERE oi.order_id = $1
     ORDER BY oi.id`,
    [orderId]
  );

  const dealIds = [...new Set(itemRows.map((it) => it.deal_id).filter((id) => id !== null))];
  const dealItemsByDeal = new Map();

  if (dealIds.length > 0) {
    const { rows: dealItemRows } = await query(
      `SELECT deal_id, item_text
       FROM deal_items
       WHERE deal_id = ANY($1::int[])
       ORDER BY sort_order, id`,
      [dealIds]
    );

    for (const row of dealItemRows) {
      if (!dealItemsByDeal.has(row.deal_id)) {
        dealItemsByDeal.set(row.deal_id, []);
      }
      dealItemsByDeal.get(row.deal_id).push(row.item_text);
    }
  }

  const items = itemRows.map((row) => {
    const item = {
      variant_id: row.variant_id,
      deal_id: row.deal_id,
      item_name: row.item_name,
      name_print: row.name_print,
      variant_name: row.variant_name,
      qty: row.qty,
      unit_price: toNumber(row.unit_price),
      line_total: toNumber(row.line_total),
      notes: row.notes,
    };

    if (row.deal_id !== null) {
      item.deal_items = dealItemsByDeal.get(row.deal_id) || [];
    }

    return item;
  });

  return {
    id: order.id,
    order_date: order.order_date,
    order_no: order.order_no,
    serial_no: order.serial_no ?? null,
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
    notes: order.notes,
    cancellation_reason: order.cancellation_reason,
    created_by: order.created_by,
    cashier_name: order.cashier_name ?? null,
    created_at: order.created_at,
    items,
  };
}
