import {
  SLIP_WIDTH,
  centerWrapped,
  divider,
  formatMoney,
  lrLine,
  toAscii,
} from './format.js';

export function buildZReport(shift = {}, settings = {}) {
  const lines = [];
  const restaurantName = settings.restaurant_name || 'Khan Dera Restaurant & Fast Food';
  lines.push(...centerWrapped(restaurantName.toUpperCase()));
  lines.push(...centerWrapped('Z-REPORT / SHIFT CLOSE'));
  lines.push(divider('='));

  const closedAt = shift.closed_at ? new Date(shift.closed_at) : new Date();
  lines.push(lrLine('Closed', closedAt.toLocaleString()));
  if (shift.closed_by_name) {
    lines.push(...wrapSafe(`Cashier: ${shift.closed_by_name}`));
  }
  lines.push(divider('-'));

  lines.push(lrLine('Opening Cash', formatMoney(shift.opening_cash)));
  lines.push(lrLine('Closing Cash (counted)', formatMoney(shift.closing_cash)));
  lines.push(divider('-'));

  lines.push(lrLine('Orders', String(shift.orders_count ?? 0)));
  lines.push(lrLine('Cancelled', String(shift.cancelled_count ?? 0)));
  lines.push(divider('-'));

  lines.push(lrLine('Sales Total', formatMoney(shift.sales_total)));
  lines.push(lrLine('  Cash', formatMoney(shift.cash_sales)));
  lines.push(lrLine('  Card', formatMoney(shift.card_sales)));
  lines.push(lrLine('  Online', formatMoney(shift.online_sales)));
  lines.push(lrLine('Refunds', `-${formatMoney(shift.refunds_total)}`));
  lines.push(lrLine('Discounts', `-${formatMoney(shift.discounts_total)}`));
  lines.push(divider('='));

  lines.push(lrLine('Expected Cash', formatMoney(shift.expected_cash)));
  const variance = Number(shift.variance ?? 0);
  const varStr = (variance >= 0 ? '+' : '') + formatMoney(variance);
  lines.push(lrLine('Variance', varStr));
  lines.push(divider('='));

  if (shift.notes) {
    lines.push(...wrapSafe(`Notes: ${shift.notes}`));
  }
  lines.push(...centerWrapped('End of Shift'));
  return lines.map((l) => String(l).slice(0, SLIP_WIDTH));
}

function wrapSafe(text) {
  // lazy import to avoid circular; inline simple wrap
  const clean = toAscii(text);
  if (!clean) return [];
  const words = clean.split(' ');
  const out = [];
  let cur = '';
  for (const w of words) {
    const cand = cur ? `${cur} ${w}` : w;
    if (cand.length <= SLIP_WIDTH) cur = cand;
    else { if (cur) out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  return out;
}