import {
  SLIP_WIDTH,
  centerLine,
  divider,
  formatOrderDateTime,
  formatOrderTypeLabel,
  toAscii,
  wrapText,
} from './format.js';

export function buildCancelSlip(order = {}) {
  const lines = [];

  lines.push(divider('='));
  lines.push(centerLine('*** ORDER CANCELLED ***'));
  lines.push(centerLine(`ORDER #${order.order_no ?? '-'}`));
  lines.push(divider('='));

  const typeLabel = formatOrderTypeLabel(order.order_type);
  const timeLabel = formatOrderDateTime(order);
  lines.push(`${typeLabel} | ${timeLabel}`);

  if (order.cancellation_reason) {
    lines.push(...wrapText(`Reason: ${order.cancellation_reason}`));
  }
  if (order.cashier_name) {
    lines.push(...wrapText(`By: ${order.cashier_name}`));
  }

  lines.push(divider('-'));
  lines.push('Items (cancelled):');
  for (const item of order.items || []) {
    const name = toAscii(item.name_print || item.item_name || 'Item');
    lines.push(`${item.qty} x ${name}`);
  }
  lines.push(divider('='));

  return lines;
}
