import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SLIP_WIDTH } from './format.js';
import { buildReceipt } from './receipt.js';
import { buildKitchenTicket } from './kitchenTicket.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../../..');

const ordersPath = path.join(repoRoot, 'frontend/src/mock/orders.json');
const settingsPath = path.join(repoRoot, 'frontend/src/mock/settings.json');

const orders = JSON.parse(fs.readFileSync(ordersPath, 'utf8'));
const settings = fs.existsSync(settingsPath)
  ? JSON.parse(fs.readFileSync(settingsPath, 'utf8'))
  : {
      restaurant_name: 'Khan Dera Restaurant & Fast Food',
      address: 'Main Majhi Sultan Road, Near 482 Adda',
      phone: '0329-0187845',
      receipt_footer: 'Thank you! Home Delivery: 0329-0187845',
    };

function assertValidSlip(name, lines) {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.length > SLIP_WIDTH) {
      throw new Error(`${name} line ${i + 1} exceeds ${SLIP_WIDTH} chars (${line.length}): ${line}`);
    }
    if (/[^\x20-\x7E]/.test(line)) {
      throw new Error(`${name} line ${i + 1} contains non-ASCII characters: ${line}`);
    }
  }
}

const extraSampleOrder = {
  id: 3,
  order_date: '2026-12-04',
  order_no: 3,
  order_type: 'delivery',
  customer_name: 'Bilal',
  customer_phone: '0300-1234567',
  delivery_address: 'House 12, Street 3, Near 482 Adda',
  cashier_name: 'Rabia',
  status: 'completed',
  subtotal: 4000.0,
  discount: 100.0,
  tax_percent: 5,
  tax_amount: 195.0,
  service_charge: 50.0,
  delivery_charge: 100.0,
  total: 4245.0,
  payment_method: 'cash',
  payment_status: 'paid',
  amount_received: 5000.0,
  items: [
    {
      deal_id: 4,
      item_name: 'Deal 4',
      variant_name: 'Deal',
      qty: 1,
      unit_price: 2050.0,
      line_total: 2050.0,
      notes: 'Fajita and Tikka',
      deal_items: ['2 Medium Pizza', '1 Litre Drink'],
    },
    {
      variant_id: 999,
      item_name: 'Khan Dera Special Stuffed Crust Malai Boti Pizza',
      variant_name: 'XL',
      qty: 1,
      unit_price: 1950.0,
      line_total: 1950.0,
      notes: null,
    },
  ],
};

const exactCashOrder = {
  id: 4,
  order_date: '2026-12-05',
  order_no: 4,
  order_type: 'takeaway',
  customer_name: 'Hamza',
  cashier_name: 'Rabia',
  status: 'completed',
  subtotal: 1500.0,
  discount: 0,
  tax_percent: 0,
  tax_amount: 0,
  service_charge: 0,
  delivery_charge: 0,
  total: 1500.0,
  payment_method: 'cash',
  payment_status: 'paid',
  amount_received: 1500.0,
  items: [
    {
      variant_id: 101,
      item_name: 'Tikka Pizza',
      variant_name: 'Large',
      qty: 1,
      unit_price: 1500.0,
      line_total: 1500.0,
      notes: null,
    },
  ],
};

const cardOrder = {
  id: 5,
  order_date: '2026-12-05',
  order_no: 5,
  order_type: 'dine_in',
  table_no: '4',
  cashier_name: 'Rabia',
  status: 'completed',
  subtotal: 1500.0,
  discount: 0,
  tax_percent: 0,
  tax_amount: 0,
  service_charge: 0,
  delivery_charge: 0,
  total: 1500.0,
  payment_method: 'card',
  payment_status: 'paid',
  amount_received: 2000.0,
  items: [
    {
      variant_id: 101,
      item_name: 'Tikka Pizza',
      variant_name: 'Large',
      qty: 1,
      unit_price: 1500.0,
      line_total: 1500.0,
      notes: null,
    },
  ],
};

const pendingOrder = {
  id: 6,
  order_date: '2026-12-05',
  order_no: 6,
  order_type: 'dine_in',
  table_no: '7',
  cashier_name: 'Rabia',
  status: 'placed',
  subtotal: 1500.0,
  discount: 0,
  tax_percent: 0,
  tax_amount: 0,
  service_charge: 0,
  delivery_charge: 0,
  total: 1500.0,
  payment_method: null,
  payment_status: 'unpaid',
  amount_received: null,
  items: [
    {
      variant_id: 101,
      item_name: 'Tikka Pizza',
      variant_name: 'Large',
      qty: 1,
      unit_price: 1500.0,
      line_total: 1500.0,
      notes: null,
    },
  ],
};

for (const order of [...orders, extraSampleOrder, exactCashOrder, cardOrder, pendingOrder]) {
  const receipt = buildReceipt(order, settings);
  const kitchen = buildKitchenTicket(order);

  assertValidSlip(`Receipt #${order.order_no}`, receipt);
  assertValidSlip(`Kitchen #${order.order_no}`, kitchen);

  console.log(`\n=== CASHIER RECEIPT (Order #${order.order_no}) ===`);
  console.log(receipt.join('\n'));
  console.log(`\n=== KITCHEN TICKET (Order #${order.order_no}) ===`);
  console.log(kitchen.join('\n'));
}
