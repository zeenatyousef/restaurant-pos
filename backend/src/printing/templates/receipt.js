import {
  SLIP_WIDTH,
  centerWrapped,
  divider,
  formatMoney,
  formatOrderDateTime,
  formatOrderTypeLabel,
  formatSlipItemName,
  lrLine,
  toAscii,
  wrapText,
} from './format.js';

// OWNER: Zeenat. Customer receipt (cashier printer, Epson TM-T88V = SLIP_WIDTH characters per line).
// Input: an order object shaped like frontend/src/mock/orders.json, plus the settings object.
// Output: array of text lines (plain ASCII, max SLIP_WIDTH chars per line).

export function buildReceipt(order = {}, settings = {}) {
  const lines = [];
  const restaurantName = settings.restaurant_name || 'Khan Dera Restaurant & Fast Food';
  const address = settings.address || '';
  const phone = settings.phone || '';
  const footer = settings.receipt_footer || 'Thank you for dining with us!';

  // Header (centered)
  lines.push(...centerWrapped(restaurantName.toUpperCase()));
  if (address) lines.push(...centerWrapped(address));
  if (phone) lines.push(...centerWrapped(`Tel: ${phone}`));
  lines.push(divider('='));

  // Order metadata
  const dateTime = formatOrderDateTime(order);
  lines.push(lrLine(`Order #${order.order_no ?? '-'}`, dateTime));
  if (order.cashier_name) {
    lines.push(...wrapText(`Cashier: ${order.cashier_name}`));
  }

  const typeLabel = formatOrderTypeLabel(order.order_type);
  const tableOrGuest =
    order.order_type === 'dine_in' && order.table_no
      ? `Table: ${toAscii(order.table_no)}`
      : order.customer_name
        ? toAscii(order.customer_name)
        : '';
  lines.push(lrLine(`Type: ${typeLabel}`, tableOrGuest));

  if (order.customer_phone) {
    lines.push(...wrapText(`Phone: ${order.customer_phone}`));
  }
  if (order.delivery_address) {
    lines.push(...wrapText(`Address: ${order.delivery_address}`));
  }

  const QTY_COL_WIDTH = 3;
  const AMOUNT_COL_WIDTH = 10;
  const NAME_COL_WIDTH = SLIP_WIDTH - QTY_COL_WIDTH - AMOUNT_COL_WIDTH - 2;

  lines.push(divider('-'));
  lines.push(
    `${'ITEM'.padEnd(NAME_COL_WIDTH, ' ')} ${'QTY'.padStart(QTY_COL_WIDTH, ' ')} ${'AMOUNT'.padStart(AMOUNT_COL_WIDTH, ' ')}`
  );
  lines.push(divider('-'));

  // Items
  for (const item of order.items || []) {
    const fullName = formatSlipItemName(item);
    const qtyRaw = String(item.qty ?? 1);
    const qtyStr = qtyRaw.padStart(QTY_COL_WIDTH, ' ');
    const amtRaw = formatMoney(
      item.line_total ?? Number(item.qty || 1) * Number(item.unit_price || 0)
    );
    const amtStr = amtRaw.padStart(AMOUNT_COL_WIDTH, ' ');
    const wrapped = wrapText(fullName, NAME_COL_WIDTH);
    const nameLines = wrapped.length > 0 ? wrapped : ['Item'];

    const rightPart = `${qtyStr} ${amtStr}`;
    const firstNameWidth = Math.max(1, SLIP_WIDTH - rightPart.length - 1);
    const firstName = nameLines[0].slice(0, firstNameWidth).padEnd(firstNameWidth, ' ');
    lines.push(`${firstName} ${rightPart}`);

    for (let i = 1; i < nameLines.length; i++) {
      lines.push(nameLines[i]);
    }
  }

  lines.push(divider('-'));

  // Totals
  lines.push(lrLine('Subtotal', formatMoney(order.subtotal)));
  if (Number(order.discount || 0) > 0) {
    lines.push(lrLine('Discount', `-${formatMoney(order.discount)}`));
  }
  if (Number(order.tax_amount || 0) > 0) {
    const pct = Number(order.tax_percent || 0);
    lines.push(lrLine(pct > 0 ? `Tax (${pct}%)` : 'Tax', formatMoney(order.tax_amount)));
  }
  if (Number(order.service_charge || 0) > 0) {
    lines.push(lrLine('Service Charge', formatMoney(order.service_charge)));
  }
  if (Number(order.delivery_charge || 0) > 0) {
    lines.push(lrLine('Delivery Charge', formatMoney(order.delivery_charge)));
  }

  lines.push(divider('='));
  lines.push(lrLine('TOTAL', formatMoney(order.total)));
  lines.push(divider('='));

  if (order.payment_method) {
    const payMethod = toAscii(order.payment_method).toUpperCase();
    const payStatus = order.payment_status === 'paid' ? 'PAID' : 'UNPAID';
    lines.push(lrLine(`Payment: ${payMethod}`, `Status: ${payStatus}`));
  } else {
    lines.push(
      order.payment_status === 'paid'
        ? lrLine('Payment: Pending', 'Status: PAID')
        : 'Payment: Pending'
    );
  }

  const isCashPaid =
    String(order.payment_method || '').trim().toLowerCase() === 'cash' &&
    String(order.payment_status || '').trim().toLowerCase() === 'paid';
  const hasAmountReceived =
    order.amount_received !== null &&
    order.amount_received !== undefined &&
    order.amount_received !== '' &&
    Number.isFinite(Number(order.amount_received));

  if (isCashPaid && hasAmountReceived) {
    const received = Number(order.amount_received);
    const change = received - Number(order.total || 0);
    lines.push(lrLine('Cash Received', formatMoney(received)));
    lines.push(lrLine('Change', formatMoney(change)));
  }

  lines.push(divider('-'));
  lines.push(...centerWrapped(footer));

  return lines.map((line) => line.slice(0, SLIP_WIDTH));
}
