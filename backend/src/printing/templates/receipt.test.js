import { describe, expect, test } from 'bun:test';
import { buildReceipt, buildReceiptFormatted } from './receipt.js';
import { buildKitchenTicket } from './kitchenTicket.js';
import { buildZReport } from './zReport.js';
import { buildEscPosBuffer } from '../escpos.js';
import { SLIP_WIDTH } from './format.js';

const baseOrder = {
  id: 1,
  order_no: 12,
  order_type: 'takeaway',
  status: 'placed',
  subtotal: 700,
  discount: 0,
  tax_percent: 0,
  tax_amount: 0,
  service_charge: 0,
  delivery_charge: 0,
  total: 700,
  payment_method: 'cash',
  payment_status: 'paid',
  items: [],
};

function linesFor(order) {
  return buildReceipt({ ...baseOrder, ...order }, {});
}

describe('receipt cash tender lines', () => {
  test('prints cash received and the change when the customer pays more', () => {
    const lines = linesFor({ amount_received: 1000 });

    expect(lines).toContain('Cash Received                     Rs 1,000');
    expect(lines).toContain('Change                              Rs 300');
  });

  test('prints cash received without a change line when the amount is exact', () => {
    const lines = linesFor({ amount_received: 700 });

    expect(lines.some((line) => line.includes('Cash Received'))).toBe(true);
    expect(lines.some((line) => line.includes('Change'))).toBe(false);
  });

  test('adds no cash lines when the cashier left the amount blank', () => {
    const lines = linesFor({ amount_received: null });

    expect(lines.some((line) => /Cash Received|Change/.test(line))).toBe(false);
  });

  test('keeps every line within the printer width', () => {
    const lines = linesFor({ amount_received: 123456 });

    expect(lines.every((line) => line.length <= SLIP_WIDTH)).toBe(true);
  });
});

describe('receipt unit price lines for qty > 1', () => {
  const multiQtyOrder = {
    order_no: 44,
    subtotal: 11900,
    total: 11900,
    items: [
      {
        variant_id: 80,
        item_name: 'Cold Drink',
        variant_name: '1.5 Litre',
        qty: 1,
        unit_price: 200,
        line_total: 200,
      },
      {
        variant_id: 59,
        item_name: 'Zinger Burger',
        variant_name: 'Regular',
        qty: 2,
        unit_price: 350,
        line_total: 700,
      },
      {
        variant_id: 102,
        item_name: 'Tikka Pizza',
        variant_name: 'Large',
        qty: 3,
        unit_price: 1000,
        line_total: 3000,
      },
      {
        variant_id: 999,
        item_name: 'Khan Dera Special Stuffed Crust Malai Boti Pizza',
        variant_name: 'XL',
        qty: 2,
        unit_price: 1950,
        line_total: 3900,
      },
      {
        deal_id: 4,
        item_name: 'Deal 4',
        variant_name: 'Deal',
        qty: 2,
        unit_price: 2050,
        line_total: 4100,
        deal_items: ['2 Medium Pizza', '1 Litre Drink'],
      },
    ],
  };

  test('prints indented "@ Rs X each" after wrapped/amount lines only when qty > 1', () => {
    const lines = linesFor(multiQtyOrder);

    expect(lines.some((line) => line.includes('@ Rs 200 each'))).toBe(false);
    expect(lines).toContain('  @ Rs 350 each');
    expect(lines).toContain('  @ Rs 1,000 each');
    expect(lines).toContain('  @ Rs 1,950 each');
    expect(lines).toContain('  @ Rs 2,050 each');

    const wrapTailIdx = lines.indexOf('Crust Malai Boti Pizza (XL)');
    expect(wrapTailIdx).toBeGreaterThan(-1);
    expect(lines[wrapTailIdx + 1]).toBe('  @ Rs 1,950 each');

    expect(lines.every((line) => line.length <= SLIP_WIDTH)).toBe(true);
  });

  test('kitchen ticket does not include any unit or line prices', () => {
    const kitchenLines = buildKitchenTicket({ ...baseOrder, ...multiQtyOrder });
    expect(kitchenLines.some((line) => /Rs\s|@\sRs|each/.test(line))).toBe(false);
    expect(kitchenLines.every((line) => line.length <= SLIP_WIDTH)).toBe(true);
  });
});

describe('receipt online and card payment lines', () => {
  test('prints Payment: ONLINE without Status: PAID, Cash Received, or Change lines', () => {
    const lines = linesFor({
      payment_method: 'online',
      payment_status: 'paid',
      amount_received: 2000,
    });

    expect(lines).toContain('Payment: ONLINE');
    expect(lines.some((line) => /Status:\s*PAID/i.test(line))).toBe(false);
    expect(lines.some((line) => /Cash Received|Change/.test(line))).toBe(false);
    expect(lines.every((line) => line.length <= SLIP_WIDTH)).toBe(true);
  });

  test('prints Payment: CARD without Status: PAID, Cash Received, or Change lines', () => {
    const lines = linesFor({
      payment_method: 'card',
      payment_status: 'paid',
      amount_received: 2000,
    });

    expect(lines).toContain('Payment: CARD');
    expect(lines.some((line) => /Status:\s*PAID/i.test(line))).toBe(false);
    expect(lines.some((line) => /Cash Received|Change/.test(line))).toBe(false);
    expect(lines.every((line) => line.length <= SLIP_WIDTH)).toBe(true);
  });

  test('prints no Payment, Pending, Unpaid, or Status text on unpaid orders and no double separator', () => {
    for (const unpaid of [
      { payment_method: 'cash', payment_status: 'unpaid', amount_received: 1000 },
      { payment_method: null, payment_status: 'unpaid', order_type: 'delivery' },
    ]) {
      const lines = linesFor(unpaid);
      expect(lines.some((line) => /Pending|Unpaid|Status|Payment:|Cash Received|Change/i.test(line))).toBe(false);
      // No double separator between TOTAL's === and thank-you line
      const totalDividerIdx = lines.lastIndexOf('==========================================');
      expect(totalDividerIdx).toBeGreaterThan(-1);
      expect(lines[totalDividerIdx + 1]).toContain('Thank you');
      expect(lines.every((line) => line.length <= SLIP_WIDTH)).toBe(true);
    }
  });
});

describe('receipt header formatting, long names, and ESC/POS bytes', () => {
  test('splits default restaurant name into centered KHAN DERA and RESTAURANT & FAST FOOD lines', () => {
    const { lines, styles } = buildReceiptFormatted(
      { ...baseOrder, amount_received: 1000 },
      {
        restaurant_name: 'Khan Dera Restaurant & Fast Food',
        address: 'Main Majhi Sultan Road, Near 482 Adda',
        phone: '0329-0187845',
      }
    );

    expect(lines[0].trim()).toBe('KHAN DERA');
    expect(lines[1].trim()).toBe('RESTAURANT & FAST FOOD');
    expect(styles[0]).toEqual({ bold: true, size: 'double', align: 'center' });
    expect(styles[1]).toEqual({ bold: true, size: 'normal' });
    expect(styles[2]).toBeNull();
    expect(lines.every((line) => line.length <= SLIP_WIDTH)).toBe(true);
    expect(lines.every((line) => !/[^\x20-\x7E]|^##/.test(line))).toBe(true);
  });

  test('handles long restaurant names (>21 and >42 chars) without crashing or overflowing', () => {
    const over21 = buildReceiptFormatted(baseOrder, {
      restaurant_name: 'The Grand Royal Palace Restaurant & Grill',
    });
    expect(over21.lines.every((l) => l.length <= SLIP_WIDTH)).toBe(true);
    expect(over21.styles[0]?.size).toBe('double-height');

    const over42Spaces = buildReceiptFormatted(baseOrder, {
      restaurant_name: 'Al Madina Royal Heritage Traditional Pakistani Restaurant & Grill House',
    });
    expect(over42Spaces.lines.every((l) => l.length <= SLIP_WIDTH)).toBe(true);
    expect(over42Spaces.lines[0].trim().length).toBeGreaterThan(0);

    const over42SingleWord = buildReceiptFormatted(baseOrder, {
      restaurant_name: 'A'.repeat(55),
    });
    expect(over42SingleWord.lines.every((l) => l.length <= SLIP_WIDTH)).toBe(true);
    expect(over42SingleWord.styles[0]?.size).toBe('double-height');
  });

  test('emits ESC/POS double-size and bold ON/OFF bytes around header, TOTAL, Cash Received, and Change', () => {
    const { lines, styles } = buildReceiptFormatted(
      { ...baseOrder, amount_received: 1000 },
      { restaurant_name: 'Khan Dera Restaurant & Fast Food' }
    );
    const buf = buildEscPosBuffer(lines, { lineStyles: styles });

    const BOLD_ON = Buffer.from([0x1b, 0x45, 0x01]);
    const BOLD_OFF = Buffer.from([0x1b, 0x45, 0x00]);
    const DOUBLE_ON = Buffer.from([0x1d, 0x21, 0x11]);
    const DOUBLE_OFF = Buffer.from([0x1d, 0x21, 0x00]);
    const ALIGN_CENTER = Buffer.from([0x1b, 0x61, 0x01]);
    const ALIGN_LEFT = Buffer.from([0x1b, 0x61, 0x00]);

    const expectedHeaderLine0 = Buffer.concat([
      DOUBLE_ON,
      BOLD_ON,
      ALIGN_CENTER,
      Buffer.from('KHAN DERA\n', 'ascii'),
      ALIGN_LEFT,
      BOLD_OFF,
      DOUBLE_OFF,
    ]);
    expect(buf.includes(expectedHeaderLine0)).toBe(true);

    const expectedHeaderLine1 = Buffer.concat([
      BOLD_ON,
      Buffer.from(`${lines[1]}\n`, 'ascii'),
      BOLD_OFF,
    ]);
    expect(buf.includes(expectedHeaderLine1)).toBe(true);

    for (const prefix of ['TOTAL', 'Cash Received', 'Change']) {
      const targetLine = lines.find((l) => l.startsWith(prefix));
      expect(targetLine).toBeDefined();
      const expectedBold = Buffer.concat([BOLD_ON, Buffer.from(`${targetLine}\n`, 'ascii'), BOLD_OFF]);
      expect(buf.includes(expectedBold)).toBe(true);
    }

    const FONT_A = Buffer.from([0x1b, 0x4d, 0x00]);
    const FONT_B = Buffer.from([0x1b, 0x4d, 0x01]);
    const expectedCredit = Buffer.concat([
      Buffer.from('\n', 'ascii'),
      ALIGN_CENTER,
      FONT_B,
      Buffer.from('Software by Gen-Z Tech | 0312-7413847\n', 'ascii'),
      FONT_A,
      ALIGN_LEFT,
    ]);
    expect(buf.includes(expectedCredit)).toBe(true);
  });

  test('appends one-line centered Font B Gen-Z Tech credit at the bottom of customer receipt only', () => {
    const { lines, styles } = buildReceiptFormatted(baseOrder, {});
    const n = lines.length;

    expect(lines[n - 2]).toBe('');
    expect(lines[n - 1]).toBe('  Software by Gen-Z Tech | 0312-7413847');
    expect(styles[n - 1]).toEqual({ font: 'B', align: 'center' });
    expect(lines.every((l) => l.length <= SLIP_WIDTH)).toBe(true);

    const kitchen = buildKitchenTicket(baseOrder);
    expect(kitchen.some((l) => /Gen-Z Tech|0312-?7413847/.test(l))).toBe(false);

    const zReport = buildZReport({ opening_cash: 1000, closing_cash: 1000, expected_cash: 1000 }, {});
    expect(zReport.some((l) => /Gen-Z Tech|0312-?7413847/.test(l))).toBe(false);
  });
});
