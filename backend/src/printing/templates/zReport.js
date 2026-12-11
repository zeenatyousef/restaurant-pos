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

  lines.push(lrLine('Sales Total (net)', formatMoney(shift.sales_total)));
  lines.push(lrLine('  Cash Sales (gross)', formatMoney(shift.cash_sales_gross ?? shift.cash_sales)));
  lines.push(lrLine('  Card Sales', formatMoney(shift.card_sales)));
  lines.push(lrLine('  Online Sales', formatMoney(shift.online_sales ?? 0)));
  const creditSales = Number(shift.credit_sales ?? 0);
  const recCash = Number(shift.credit_recoveries_cash ?? 0);
  const recCard = Number(shift.credit_recoveries_card ?? 0);
  const recOnline = Number(shift.credit_recoveries_online ?? 0);
  if (creditSales > 0 || recCash > 0 || recCard > 0 || recOnline > 0) {
    lines.push(lrLine('  Credit Sales (Udhar)', formatMoney(creditSales)));
    lines.push(lrLine('Credit Recov. (Cash)', formatMoney(recCash)));
    lines.push(lrLine('Credit Recov. (Card)', formatMoney(recCard)));
    lines.push(lrLine('Credit Recov. (Online)', formatMoney(recOnline)));
  }
  lines.push(lrLine('Cash Refunds (drawer)', `-${formatMoney(shift.cash_refunds ?? shift.refunds_total)}`));
  lines.push(lrLine('Card Refunds (card)', formatMoney(shift.card_refunds ?? 0)));
  lines.push(lrLine('Online Refunds (online)', formatMoney(shift.online_refunds ?? 0)));
  lines.push(lrLine('Discounts', `-${formatMoney(shift.discounts_total)}`));
  if (Number(shift.card_refunds ?? 0) > 0 || Number(shift.online_refunds ?? 0) > 0) {
    lines.push(...wrapSafe('Note: Card/online refunds do not deduct from cash drawer.'));
  }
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