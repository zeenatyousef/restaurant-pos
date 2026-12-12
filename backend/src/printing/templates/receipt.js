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
import { RECEIPT_CREDIT_LINES } from './brand.js';

// OWNER: Zeenat. Customer receipt (cashier printer, Bixolon SRP-350plusIII = SLIP_WIDTH characters per line).
// Input: an order object shaped like frontend/src/mock/orders.json, plus the settings object.
// Output: array of text lines (plain ASCII, max SLIP_WIDTH chars per line).

const DOUBLE_WIDTH_LIMIT = Math.floor(SLIP_WIDTH / 2); // 21 chars in 2x width mode
const SUBTITLE_KEYWORDS = new Set([
  'RESTAURANT',
  'CAFE',
  'HOTEL',
  'BAKERY',
  'KITCHEN',
  'GRILL',
  'BISTRO',
  'SWEETS',
  'BBQ',
  'PAKWAN',
]);

function splitRestaurantName(rawName) {
  const clean = toAscii(rawName).toUpperCase();
  if (!clean) return { primary: '', secondary: '' };

  const words = clean.split(' ').filter(Boolean);
  const splitIdx = words.findIndex((w, i) => i >= 1 && SUBTITLE_KEYWORDS.has(w));
  if (splitIdx !== -1) {
    return {
      primary: words.slice(0, splitIdx).join(' '),
      secondary: words.slice(splitIdx).join(' '),
    };
  }

  if (clean.length <= DOUBLE_WIDTH_LIMIT || words.length < 2 || words[0].length > DOUBLE_WIDTH_LIMIT) {
    return { primary: clean, secondary: '' };
  }

  const primaryWords = [];
  let len = 0;
  for (const w of words) {
    const nextLen = len === 0 ? w.length : len + 1 + w.length;
    if (nextLen <= DOUBLE_WIDTH_LIMIT) {
      primaryWords.push(w);
      len = nextLen;
    } else {
      break;
    }
  }
  return {
    primary: primaryWords.join(' '),
    secondary: words.slice(primaryWords.length).join(' '),
  };
}

export function buildReceiptFormatted(order = {}, settings = {}) {
  const lines = [];
  const styles = [];
  const pushLine = (text, style = null) => {
    lines.push(String(text).slice(0, SLIP_WIDTH));
    styles.push(style);
  };
  const pushLines = (list, style = null) => {
    for (const item of list) pushLine(item, style);
  };

  const rawName = toAscii(settings.restaurant_name) ? settings.restaurant_name : 'Khan Dera Restaurant & Fast Food';
  const address = settings.address || '';
  const phone = settings.phone || '';
  const footer = settings.receipt_footer || 'Thank you for dining with us!';

  // Header (centered; primary part double size when <= 21 chars, else double-height only)
  const { primary, secondary } = splitRestaurantName(rawName);
  const primaryLines = centerWrapped(primary, SLIP_WIDTH);
  const useDoubleWidth =
    primaryLines.length === 1 && primaryLines[0].trim().length <= DOUBLE_WIDTH_LIMIT;
  pushLines(primaryLines, {
    bold: true,
    size: useDoubleWidth ? 'double' : 'double-height',
    ...(useDoubleWidth ? { align: 'center' } : {}),
  });
  if (secondary) {
    pushLines(centerWrapped(secondary, SLIP_WIDTH), { bold: true, size: 'normal' });
  }
  if (address) pushLines(centerWrapped(address));
  if (phone) pushLines(centerWrapped(`Tel: ${phone}`));
  pushLine(divider('='));

  // Order metadata
  const dateTime = formatOrderDateTime(order);
  pushLine(lrLine(`Order #${order.order_no ?? '-'}`, dateTime));
  if (order.cashier_name) {
    pushLines(wrapText(`Cashier: ${order.cashier_name}`));
  }

  const typeLabel = formatOrderTypeLabel(order.order_type);
  const tableOrGuest =
    order.order_type === 'dine_in' && order.table_no
      ? `Table: ${toAscii(order.table_no)}`
      : order.customer_name
        ? toAscii(order.customer_name)
        : '';
  pushLine(lrLine(`Type: ${typeLabel}`, tableOrGuest));

  if (order.customer_phone) {
    pushLines(wrapText(`Phone: ${order.customer_phone}`));
  }
  if (order.delivery_address) {
    pushLines(wrapText(`Address: ${order.delivery_address}`));
  }

  const QTY_COL_WIDTH = 3;
  const AMOUNT_COL_WIDTH = 10;
  const NAME_COL_WIDTH = SLIP_WIDTH - QTY_COL_WIDTH - AMOUNT_COL_WIDTH - 2;

  pushLine(divider('-'));
  pushLine(
    `${'ITEM'.padEnd(NAME_COL_WIDTH, ' ')} ${'QTY'.padStart(QTY_COL_WIDTH, ' ')} ${'AMOUNT'.padStart(AMOUNT_COL_WIDTH, ' ')}`
  );
  pushLine(divider('-'));

  // Items
  for (const item of order.items || []) {
    const fullName = formatSlipItemName(item);
    const qty = Number(item.qty ?? 1);
    const qtyRaw = String(item.qty ?? 1);
    const qtyStr = qtyRaw.padStart(QTY_COL_WIDTH, ' ');
    const unitPrice =
      item.unit_price !== undefined && item.unit_price !== null
        ? Number(item.unit_price)
        : item.price !== undefined && item.price !== null
          ? Number(item.price)
          : item.line_total !== undefined && item.line_total !== null && qty > 0
            ? Number(item.line_total) / qty
            : 0;
    const amtRaw = formatMoney(item.line_total ?? qty * unitPrice);
    const amtStr = amtRaw.padStart(AMOUNT_COL_WIDTH, ' ');
    const wrapped = wrapText(fullName, NAME_COL_WIDTH);
    const nameLines = wrapped.length > 0 ? wrapped : ['Item'];

    const rightPart = `${qtyStr} ${amtStr}`;
    const firstNameWidth = Math.max(1, SLIP_WIDTH - rightPart.length - 1);
    const firstName = nameLines[0].slice(0, firstNameWidth).padEnd(firstNameWidth, ' ');
    pushLine(`${firstName} ${rightPart}`);

    for (let i = 1; i < nameLines.length; i++) {
      pushLine(nameLines[i]);
    }

    if (qty > 1) {
      pushLine(`  @ ${formatMoney(unitPrice)} each`);
    }
  }

  pushLine(divider('-'));

  // Totals
  pushLine(lrLine('Subtotal', formatMoney(order.subtotal)));
  if (Number(order.discount || 0) > 0) {
    pushLine(lrLine('Discount', `-${formatMoney(order.discount)}`));
  }
  if (Number(order.tax_amount || 0) > 0) {
    const pct = Number(order.tax_percent || 0);
    pushLine(lrLine(pct > 0 ? `Tax (${pct}%)` : 'Tax', formatMoney(order.tax_amount)));
  }
  if (Number(order.service_charge || 0) > 0) {
    pushLine(lrLine('Service Charge', formatMoney(order.service_charge)));
  }
  if (Number(order.delivery_charge || 0) > 0) {
    pushLine(lrLine('Delivery Charge', formatMoney(order.delivery_charge)));
  }

  pushLine(divider('='));
  pushLine(lrLine('TOTAL', formatMoney(order.total)), { bold: true, size: 'normal' });
  pushLine(divider('='));

  // Cash tender: only paid cash orders with an entered amount produce this pair
  let hasPaymentSection = false;
  const isPaid = String(order.payment_status || '').trim().toLowerCase() === 'paid';
  const isCashPaid =
    String(order.payment_method || '').trim().toLowerCase() === 'cash' && isPaid;
  if (isCashPaid && order.amount_received !== null && order.amount_received !== undefined) {
    const received = Number(order.amount_received);
    const change = received - Number(order.total || 0);
    pushLine(lrLine('Cash Received', formatMoney(received)), { bold: true, size: 'normal' });
    if (change > 0) {
      pushLine(lrLine('Change', formatMoney(change)), { bold: true, size: 'normal' });
    }
    hasPaymentSection = true;
  }

  const isCredit = String(order.payment_method || '').trim().toLowerCase() === 'credit';
  if (isCredit) {
    const paidNow = Number(order.credit_paid_now || 0);
    if (paidNow > 0) {
      const paidNowMethod = toAscii(order.paid_now_method || '').trim().toUpperCase();
      const paidNowLabel = paidNowMethod ? `Paid now (${paidNowMethod})` : 'Paid now';
      pushLine(lrLine(paidNowLabel, formatMoney(paidNow)));
    }
    const balanceDue =
      order.credit_balance_due !== undefined && order.credit_balance_due !== null
        ? Number(order.credit_balance_due)
        : Math.max(0, Number(order.total || 0) - paidNow);
    pushLine(lrLine('BALANCE DUE', formatMoney(balanceDue)), { bold: true, size: 'normal' });
    pushLine('UDHAR / CREDIT', { bold: true, size: 'normal' });
    const custName = toAscii(order.customer_name || '').trim();
    if (custName) {
      pushLine(`Customer: ${custName}`.slice(0, SLIP_WIDTH));
    }
    if (order.customer_balance_after !== null && order.customer_balance_after !== undefined) {
      pushLine(lrLine('Total Udhar Balance', formatMoney(order.customer_balance_after)));
    }
    hasPaymentSection = true;
  } else if (isPaid && order.payment_method) {
    const payMethod = toAscii(order.payment_method).toUpperCase();
    pushLine(`Payment: ${payMethod}`);
    hasPaymentSection = true;
  }

  if (hasPaymentSection) {
    pushLine(divider('-'));
  }
  pushLines(centerWrapped(footer));
  pushLine('');
  for (const creditLine of RECEIPT_CREDIT_LINES) {
    pushLines(centerWrapped(creditLine, SLIP_WIDTH), { font: 'B', align: 'center' });
  }

  return { lines, styles };
}

export function buildReceipt(order = {}, settings = {}) {
  return buildReceiptFormatted(order, settings).lines;
}
