import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildConfig } from '../src/config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(__dirname, '..');

test('buildConfig parses SLIP_WIDTH (24..64, default 42) and warns on invalid values', () => {
  assert.equal(buildConfig({}).slipWidth, 42);
  assert.equal(buildConfig({ SLIP_WIDTH: '' }).slipWidth, 42);
  assert.equal(buildConfig({ SLIP_WIDTH: '32' }).slipWidth, 32);
  assert.equal(buildConfig({ SLIP_WIDTH: '24' }).slipWidth, 24);
  assert.equal(buildConfig({ SLIP_WIDTH: '64' }).slipWidth, 64);

  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...args) => warnings.push(args.join(' '));
  try {
    assert.equal(buildConfig({ SLIP_WIDTH: '10' }).slipWidth, 42);
    assert.equal(buildConfig({ SLIP_WIDTH: '100' }).slipWidth, 42);
    assert.equal(buildConfig({ SLIP_WIDTH: 'abc' }).slipWidth, 42);
    assert.equal(buildConfig({ SLIP_WIDTH: '32.5' }).slipWidth, 42);
  } finally {
    console.warn = origWarn;
  }
  assert.equal(warnings.length, 4);
  assert.equal(warnings.every((w) => w.includes('SLIP_WIDTH')), true);
});

function renderAllSlipsWithWidth(widthEnv) {
  const script = `
    import { SLIP_WIDTH } from './src/printing/templates/format.js';
    import { buildReceiptFormatted } from './src/printing/templates/receipt.js';
    import { buildKitchenTicket } from './src/printing/templates/kitchenTicket.js';
    import { buildCancelSlip } from './src/printing/templates/cancelSlip.js';
    import { buildZReport } from './src/printing/templates/zReport.js';

    const order = {
      order_no: 88,
      order_date: '2026-12-13',
      order_type: 'dine_in',
      table_no: '12',
      cashier_name: 'Muhammad Cashier',
      subtotal: 2500,
      discount: 0,
      tax_percent: 0,
      tax_amount: 0,
      service_charge: 0,
      delivery_charge: 0,
      total: 2500,
      payment_method: 'cash',
      payment_status: 'paid',
      amount_received: 3000,
      items: [
        {
          item_name: 'Special Stuffed Crust Malai Boti Pizza',
          variant_name: 'XL',
          qty: 2,
          unit_price: 1250,
          line_total: 2500,
          notes: 'Extra spicy, no onion, raita separate please',
        },
      ],
    };

    const creditOrder = {
      ...order,
      payment_method: 'credit',
      payment_status: 'unpaid',
      amount_received: null,
      customer_name: 'Muhammad Abdullah Khan Tariq',
      credit_paid_now: 1000,
      credit_paid_now_method: 'cash',
      credit_balance_due: 1500,
      customer_balance_after: 4300,
    };

    const zReport = {
      opening_cash: 1000,
      closing_cash: 4500,
      sales_total: 5000,
      cash_sales_gross: 2500,
      card_sales: 0,
      online_sales: 0,
      credit_sales: 1500,
      credit_recoveries_cash: 1000,
      credit_recoveries_card: 250,
      credit_recoveries_online: 500,
      expected_cash: 4500,
    };

    console.log(JSON.stringify({
      slipWidth: SLIP_WIDTH,
      receipt: buildReceiptFormatted(order).lines,
      creditReceipt: buildReceiptFormatted(creditOrder).lines,
      kitchen: buildKitchenTicket(order),
      cancel: buildCancelSlip(order, 'Customer changed mind after kitchen prep'),
      zReport: buildZReport(zReport),
    }));
  `;
  const env = { ...process.env };
  if (widthEnv === undefined) {
    delete env.SLIP_WIDTH;
  } else {
    env.SLIP_WIDTH = String(widthEnv);
  }
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: backendDir,
    env,
    encoding: 'utf8',
  });
  return JSON.parse(out);
}

test('SLIP_WIDTH=32 keeps all receipt, Udhar receipt, kitchen ticket, cancel slip, and Z-report lines <= 32 chars', () => {
  const res32 = renderAllSlipsWithWidth(32);
  assert.equal(res32.slipWidth, 32);

  for (const [name, lines] of [
    ['receipt', res32.receipt],
    ['creditReceipt', res32.creditReceipt],
    ['kitchen', res32.kitchen],
    ['cancel', res32.cancel],
    ['zReport', res32.zReport],
  ]) {
    assert.ok(lines.length > 0, `${name} should have lines`);
    for (const line of lines) {
      assert.equal(
        line.length <= 32,
        true,
        `${name} line exceeds 32 chars (${line.length}): "${line}"`
      );
    }
  }

  assert.equal(res32.receipt.includes('='.repeat(32)), true);
  assert.equal(res32.receipt.some((l) => l.includes('Cash Received') && l.includes('Rs 3,000')), true);
  assert.equal(res32.receipt.some((l) => l.includes('Change') && l.includes('Rs 500')), true);
  assert.equal(res32.creditReceipt.some((l) => l.includes('BALANCE DUE') && l.includes('Rs 1,500')), true);
  assert.equal(res32.creditReceipt.some((l) => l.includes('Total Udhar Balance') && l.includes('Rs 4,300')), true);
});

test('default SLIP_WIDTH=42 keeps 42-char dividers and all lines <= 42 chars', () => {
  const res42 = renderAllSlipsWithWidth(undefined);
  assert.equal(res42.slipWidth, 42);
  assert.equal(res42.receipt.includes('='.repeat(42)), true);
  for (const lines of [res42.receipt, res42.creditReceipt, res42.kitchen, res42.cancel, res42.zReport]) {
    for (const line of lines) {
      assert.equal(line.length <= 42, true);
    }
  }
});
