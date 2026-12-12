import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReceiptFormatted } from '../src/printing/templates/receipt.js';
import { buildZReport } from '../src/printing/templates/zReport.js';

const baseOrder = {
  order_no: 12,
  order_date: '2026-12-11',
  order_type: 'takeaway',
  subtotal: 500,
  discount: 0,
  tax_percent: 0,
  tax_amount: 0,
  service_charge: 0,
  delivery_charge: 0,
  total: 500,
  items: [{ item_name: 'Karahi', variant_name: 'Half', qty: 1, unit_price: 500, line_total: 500 }],
};

test('credit receipt prints bold UDHAR / CREDIT and truncated ASCII Customer line <= 42 chars', () => {
  const { lines, styles } = buildReceiptFormatted({
    ...baseOrder,
    payment_method: 'credit',
    payment_status: 'unpaid',
    customer_name: 'Muhammad Abdullah Khan Tariq Mehmood Alvi',
  });

  const udharIdx = lines.indexOf('UDHAR / CREDIT');
  assert.notEqual(udharIdx, -1);
  assert.equal(styles[udharIdx]?.bold, true);

  const custLine = lines.find((l) => l.startsWith('Customer: '));
  assert.ok(custLine);
  assert.equal(custLine.length <= 42, true);
  assert.equal(lines.some((l) => l.startsWith('Payment:')), false);
  for (const line of lines) {
    assert.equal(line.length <= 42, true);
  }
});

test('credit receipt with advance prints Paid now, bold BALANCE DUE, UDHAR / CREDIT, Customer, and Total Udhar Balance', () => {
  const { lines, styles } = buildReceiptFormatted({
    ...baseOrder,
    total: 1500,
    payment_method: 'credit',
    payment_status: 'unpaid',
    customer_name: 'Haji Akram',
    credit_paid_now: 1000,
    credit_balance_due: 500,
    customer_balance_after: 1300,
  });

  const paidNowIdx = lines.findIndex((l) => l.startsWith('Paid now') && l.includes('Rs 1,000'));
  const balDueIdx = lines.findIndex((l) => l.startsWith('BALANCE DUE') && l.includes('Rs 500'));
  const udharIdx = lines.indexOf('UDHAR / CREDIT');
  const custIdx = lines.indexOf('Customer: Haji Akram');
  const totalBalIdx = lines.findIndex((l) => l.startsWith('Total Udhar Balance') && l.includes('Rs 1,300'));

  assert.ok(paidNowIdx !== -1);
  assert.ok(balDueIdx > paidNowIdx);
  assert.equal(styles[balDueIdx]?.bold, true);
  assert.ok(udharIdx > balDueIdx);
  assert.ok(custIdx > udharIdx);
  assert.ok(totalBalIdx > custIdx);
  for (const line of lines) {
    assert.equal(line.length <= 42, true);
  }
});

test('credit receipt without advance omits Paid now, omits Total Udhar Balance when null, and handles large amounts <= 42 chars', () => {
  const { lines } = buildReceiptFormatted({
    ...baseOrder,
    total: 1250000,
    payment_method: 'credit',
    payment_status: 'unpaid',
    customer_name: 'Haji Akram',
    credit_paid_now: 0,
    credit_balance_due: 1250000,
    customer_balance_after: null,
  });

  assert.equal(lines.some((l) => l.startsWith('Paid now')), false);
  assert.equal(lines.some((l) => l.startsWith('BALANCE DUE') && l.includes('Rs 1,250,000')), true);
  assert.equal(lines.some((l) => l.startsWith('Total Udhar Balance')), false);
  for (const line of lines) {
    assert.equal(line.length <= 42, true);
  }
});

test('non-credit paid and unpaid receipts omit UDHAR / CREDIT lines', () => {
  const paid = buildReceiptFormatted({
    ...baseOrder,
    payment_method: 'cash',
    payment_status: 'paid',
  });
  assert.equal(paid.lines.includes('UDHAR / CREDIT'), false);
  assert.equal(paid.lines.includes('Payment: CASH'), true);

  const unpaid = buildReceiptFormatted({
    ...baseOrder,
    payment_method: null,
    payment_status: 'unpaid',
  });
  assert.equal(unpaid.lines.includes('UDHAR / CREDIT'), false);
  assert.equal(unpaid.lines.some((l) => l.startsWith('Payment:')), false);
});

test('Z-report slip omits credit lines when all credit values are 0, and includes them when > 0 (all <= 42 chars)', () => {
  const withoutCredit = buildZReport({
    opening_cash: 1000,
    closing_cash: 1500,
    sales_total: 500,
    cash_sales_gross: 500,
    card_sales: 0,
    online_sales: 0,
    expected_cash: 1500,
  });
  assert.equal(withoutCredit.some((l) => l.includes('Credit')), false);

  const withCredit = buildZReport({
    opening_cash: 1000,
    closing_cash: 1700,
    sales_total: 900,
    cash_sales_gross: 500,
    card_sales: 0,
    online_sales: 0,
    credit_sales: 400,
    credit_recoveries_cash: 200,
    credit_recoveries_card: 50,
    credit_recoveries_online: 100,
    expected_cash: 1700,
  });
  assert.equal(withCredit.some((l) => l.includes('Credit Sales (Udhar)')), true);
  assert.equal(withCredit.some((l) => l.includes('Credit Recov. (Cash)')), true);
  assert.equal(withCredit.some((l) => l.includes('Credit Recov. (Card)')), true);
  assert.equal(withCredit.some((l) => l.includes('Credit Recov. (Online)')), true);
  for (const line of withCredit) {
    assert.equal(line.length <= 42, true);
  }
});
