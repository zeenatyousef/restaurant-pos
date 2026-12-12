// One place for every API call. Pages never read mock files directly.
// VITE_USE_MOCK=true  -> data comes from src/mock/*.json (no backend needed)
// VITE_USE_MOCK=false -> data comes from the real backend (/api/...)
import menu from '../mock/menu.json';
import initialOrders from '../mock/orders.json';
import ordersExtra from '../mock/orders_extra.json';
import reports from '../mock/reports.json';
import reportsExtra from '../mock/reports_extra.json';
import purchases from '../mock/purchases.json';
import purchasesExtra from '../mock/purchases_extra.json';
import initialSettings from '../mock/settings.json';
import initialUsers from '../mock/users.json';
import initialExpenses from '../mock/expenses.json';

const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true';
const MOCK_ADMIN_PIN = import.meta.env.VITE_ADMIN_PIN || '1234';
const wait = (data) => new Promise((resolve) => setTimeout(() => resolve(data), 200));

const TOKEN_STORAGE_KEY = 'token';
const USER_STORAGE_KEY = 'user';

// Auth state kept in memory and synced with localStorage so refreshes keep login
let authToken = localStorage.getItem(TOKEN_STORAGE_KEY) || null;
let authUser = (() => {
  try {
    const raw = localStorage.getItem(USER_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
})();

let unauthorizedHandler = null;

function setAuthSession(token, user) {
  authToken = token || null;
  authUser = user || null;
  if (authToken) {
    localStorage.setItem(TOKEN_STORAGE_KEY, authToken);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
  if (authUser) {
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(authUser));
  } else {
    localStorage.removeItem(USER_STORAGE_KEY);
  }
}

function clearAuthSession() {
  setAuthSession(null, null);
}

function notifyUnauthorized() {
  clearAuthSession();
  if (typeof unauthorizedHandler === 'function') {
    unauthorizedHandler();
  }
}

// In-memory stores for mock mode so orders and print jobs persist during the session
const mockOrders = [...initialOrders, ...ordersExtra].map((order) => ({
  ...order,
  items: order.items ? order.items.map((item) => ({ ...item })) : [],
}));

// In-memory mock menu store (categories, items, variants, deals)
const mockMenu = {
  categories: (menu.categories || []).map((cat) => ({
    ...cat,
    items: (cat.items || []).map((item) => ({
      ...item,
      variants: (item.variants || []).map((v) => ({ ...v })),
    })),
  })),
  deals: (menu.deals || []).map((deal) => ({
    ...deal,
    items: [...(deal.items || [])],
  })),
};

// In-memory mock suppliers, purchases, expenses, settings, users
const mockSuppliers = [
  ...(purchases.suppliers || []),
  ...(purchasesExtra.suppliers || []),
].map((s) => ({ ...s }));

const mockPurchasesList = [
  ...(purchases.purchases || []),
  ...(purchasesExtra.purchases || []),
].map((p) => ({
  ...p,
  items: (p.items || []).map((item) => ({ ...item })),
}));

const mockExpenses = initialExpenses.map((e) => ({ ...e }));
let mockSettings = {
  ...initialSettings,
  allow_credit: initialSettings.allow_credit === true || initialSettings.allow_credit === 'true',
  auto_print: initialSettings.auto_print !== false && initialSettings.auto_print !== 'false',
};
const mockCustomers = [
  {
    id: 1,
    name: 'Haji Akram',
    phone: '0300-1112233',
    credit_limit: null,
    is_active: true,
    created_at: '2026-12-01T10:00:00Z',
    created_by: 1,
  },
  {
    id: 2,
    name: 'Tariq Mahmood',
    phone: '0321-4445566',
    credit_limit: 5000,
    is_active: true,
    created_at: '2026-12-02T12:00:00Z',
    created_by: 1,
  },
];
const mockCustomerPayments = [];
const mockUsers = initialUsers.map((u) => ({ ...u }));
const mockUserPasswords = new Map(
  mockUsers.map((u) => [Number(u.id), u.role === 'admin' ? 'admin123' : 'cashier123'])
);

const extraPurchaseIds = new Set();
const extraExpenseIds = new Set();

// Simulated print_jobs store; mockPrintFailMode can be 'none' | 'kitchen' | 'cashier' | 'both'
const mockPrintJobs = [];
let mockPrintFailMode = 'none';
let nextPrintJobId = 1;
let nextSerialNo = 1;

function shouldFailPrinter(printer) {
  if (mockPrintFailMode === 'both') return true;
  return mockPrintFailMode === printer;
}

export function getLocalDateString() {
  // Restaurant day is Asia/Karachi, not the browser clock
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
}

function clonePrintJob(job) {
  return { ...job };
}

function getJobsForOrder(orderId) {
  return mockPrintJobs
    .filter((job) => Number(job.order_id) === Number(orderId))
    .sort((a, b) => b.id - a.id)
    .map(clonePrintJob);
}

function mapMockJobStatus(jobs, printer) {
  const job = jobs.find((j) => j.printer === printer);
  if (!job) return 'not_printed';
  if (job.status === 'pending') return 'queued';
  if (job.status === 'cancelled') return 'not_printed';
  return job.status;
}

function cloneOrder(order) {
  const jobs = getJobsForOrder(order.id);
  const isCredit = order.payment_method === 'credit';
  const paidNow = isCredit
    ? Math.round(
        mockCustomerPayments
          .filter((p) => Number(p.order_id) === Number(order.id) && !p.voided_at)
          .reduce((sum, p) => sum + Number(p.amount || 0), 0) * 100
      ) / 100
    : 0;
  const orderTotal = Number(order.total || 0);
  const balCurrent =
    isCredit && order.customer_id
      ? computeMockCustomerSummary(order.customer_id).balance
      : null;

  return {
    ...order,
    items: order.items ? order.items.map((item) => ({ ...item })) : [],
    print_jobs: jobs,
    print_status: {
      receipt: mapMockJobStatus(jobs, 'cashier'),
      kitchen: mapMockJobStatus(jobs, 'kitchen'),
    },
    credit_paid_now: paidNow,
    credit_balance_due: isCredit ? Math.round((orderTotal - paidNow) * 100) / 100 : 0,
    customer_balance_after:
      isCredit && order.customer_balance_after !== undefined && order.customer_balance_after !== null
        ? Number(order.customer_balance_after)
        : null,
    customer_balance_current: balCurrent,
  };
}

function buildMockCatalogLookup() {
  const variantsById = new Map();
  for (const category of mockMenu.categories) {
    for (const item of category.items) {
      for (const variant of item.variants) {
        variantsById.set(variant.id, {
          item_name: item.name_en,
          variant_name: variant.variant_name,
          unit_price: Number(variant.price),
        });
      }
    }
  }

  const dealsById = new Map();
  for (const deal of mockMenu.deals) {
    dealsById.set(deal.id, {
      item_name: deal.name,
      variant_name: null,
      unit_price: Number(deal.price),
    });
  }

  return { variantsById, dealsById };
}

function mockLogin(username, password) {
  if (!USE_MOCK) {
    return Promise.reject(new Error('Mock login disabled'));
  }

  const cleanUsername = String(username || '').trim().toLowerCase();
  const match = mockUsers.find((u) => u.username.toLowerCase() === cleanUsername);
  const storedPass = match ? mockUserPasswords.get(Number(match.id)) : null;

  if (!match || storedPass !== password) {
    return new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Invalid username or password')), 200)
    );
  }

  if (!match.is_active) {
    return new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Account disabled')), 200)
    );
  }

  const user = {
    id: match.id,
    name: match.name,
    username: match.username,
    role: match.role,
  };
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(
    JSON.stringify({
      id: user.id,
      role: user.role,
      exp: Math.floor(Date.now() / 1000) + 60 * 60 * 12,
    })
  );
  const token = `${header}.${payload}.mock-sig`;

  setAuthSession(token, user);
  return wait({ token, user });
}

function mockGetMe() {
  if (!USE_MOCK) {
    return Promise.reject(new Error('Mock auth disabled'));
  }

  if (!authToken) {
    notifyUnauthorized();
    return Promise.reject(new Error('Login required'));
  }

  try {
    const parts = authToken.split('.');
    if (parts.length === 3) {
      const payload = JSON.parse(atob(parts[1]));
      if (payload.exp && payload.exp * 1000 < Date.now()) {
        notifyUnauthorized();
        return Promise.reject(new Error('Session expired'));
      }
    }
  } catch {
    notifyUnauthorized();
    return Promise.reject(new Error('Invalid session token'));
  }

  if (!authUser) {
    notifyUnauthorized();
    return Promise.reject(new Error('Session user not found'));
  }

  const liveUser = mockUsers.find((u) => Number(u.id) === Number(authUser.id));
  if (!liveUser) {
    notifyUnauthorized();
    return Promise.reject(new Error('Session user not found'));
  }
  if (!liveUser.is_active) {
    notifyUnauthorized();
    return Promise.reject(new Error('Account disabled'));
  }

  const synced = {
    id: liveUser.id,
    name: liveUser.name,
    username: liveUser.username,
    role: liveUser.role,
  };
  setAuthSession(authToken, synced);
  return wait({ ...synced });
}

function mockGetOrders({ date, from, to, status, type, payment_status, payment_method, cashier_id } = {}) {
  const filtered = mockOrders.filter((order) => {
    if (date && order.order_date !== date) return false;
    if (from && order.order_date < from) return false;
    if (to && order.order_date > to) return false;
    if (status) {
      const normalizedStatus = order.status === 'pending' ? 'placed' : order.status;
      const targetStatus = status === 'pending' ? 'placed' : status;
      if (normalizedStatus !== targetStatus) return false;
    }
    if (type && order.order_type !== type) return false;
    if (payment_status && order.payment_status !== payment_status) return false;
    if (payment_method) {
      if (payment_method === 'unpaid') {
        if (order.payment_status !== 'unpaid') return false;
      } else if (order.payment_method !== payment_method) {
        return false;
      }
    }
    if (cashier_id && Number(order.created_by) !== Number(cashier_id)) return false;
    return true;
  });

  // Newest first (by created_at, then order_no, then id)
  filtered.sort((a, b) => {
    const timeA = a.created_at ? Date.parse(a.created_at) : 0;
    const timeB = b.created_at ? Date.parse(b.created_at) : 0;
    if (timeB !== timeA) return timeB - timeA;
    if ((b.order_no || 0) !== (a.order_no || 0)) {
      return (b.order_no || 0) - (a.order_no || 0);
    }
    return (b.id || 0) - (a.id || 0);
  });

  return wait(filtered.map(cloneOrder));
}

function mockGetOrder(id) {
  const found = mockOrders.find((order) => Number(order.id) === Number(id));
  if (!found) {
    return Promise.reject(new Error('Order not found'));
  }
  return wait(cloneOrder(found));
}

function mockCreateOrder(payload) {
  const { variantsById, dealsById } = buildMockCatalogLookup();
  const orderDate = getLocalDateString();

  const todaysOrderNos = mockOrders
    .filter((o) => o.order_date === orderDate)
    .map((o) => Number(o.order_no) || 0);
  const nextOrderNo =
    todaysOrderNos.length > 0 ? Math.max(...todaysOrderNos) + 1 : 1;

  const nextId =
    mockOrders.length > 0
      ? Math.max(...mockOrders.map((o) => Number(o.id) || 0)) + 1
      : 1;

  const resolvedItems = (payload.items || []).map((line) => {
    const info = line.deal_id
      ? dealsById.get(line.deal_id)
      : variantsById.get(line.variant_id);

    const unitPrice = info ? info.unit_price : 0;
    const qty = Number(line.qty) || 1;

    return {
      ...(line.deal_id ? { deal_id: line.deal_id } : { variant_id: line.variant_id }),
      item_name: info ? info.item_name : 'Unknown Item',
      variant_name: info ? info.variant_name : null,
      qty,
      unit_price: unitPrice,
      line_total: unitPrice * qty,
      notes: line.notes || null,
    };
  });

  const subtotal = resolvedItems.reduce((sum, item) => sum + item.line_total, 0);
  const discount = Math.max(0, Number(payload.discount) || 0);
  const taxable = Math.max(0, subtotal - discount);
  const taxPercent = Math.max(0, Number(mockSettings.tax_percent) || 0);
  const servicePercent = Math.max(0, Number(mockSettings.service_charge_percent) || 0);
  const deliveryRate = Math.max(0, Number(mockSettings.delivery_charge) || 0);
  const taxAmount = Math.round((taxable * taxPercent) / 100 * 100) / 100;
  const serviceCharge =
    payload.order_type === 'dine_in'
      ? Math.round((taxable * servicePercent) / 100 * 100) / 100
      : 0;
  const deliveryCharge = payload.order_type === 'delivery' ? deliveryRate : 0;
  const total = Math.round((taxable + taxAmount + serviceCharge + deliveryCharge) * 100) / 100;

  let paidNow = 0;
  let paidNowMethod = null;
  if (payload.paid_now !== undefined && payload.paid_now !== null && payload.paid_now !== '') {
    if (payload.payment_method !== 'credit') {
      return Promise.reject(new Error('paid_now is only allowed for credit orders'));
    }
    const numPaidNow = Number(payload.paid_now);
    if (!Number.isFinite(numPaidNow) || numPaidNow <= 0) {
      return Promise.reject(new Error('paid_now must be a positive number'));
    }
    if (Math.round(numPaidNow * 100) !== numPaidNow * 100) {
      return Promise.reject(new Error('paid_now can have at most 2 decimal places'));
    }
    if (!['cash', 'card', 'online'].includes(payload.paid_now_method)) {
      return Promise.reject(new Error('paid_now_method must be one of: cash, card, online'));
    }
    if (numPaidNow >= total) {
      return Promise.reject(
        new Error('paid_now must be less than the order total; use a normal paid order')
      );
    }
    paidNow = Math.round(numPaidNow * 100) / 100;
    paidNowMethod = payload.paid_now_method;
  } else if (payload.paid_now_method !== undefined && payload.paid_now_method !== null && payload.paid_now_method !== '') {
    return Promise.reject(new Error('paid_now_method is only allowed when paid_now is provided'));
  }

  let creditCustomer = null;
  let creditBalanceAfter = null;
  if (payload.payment_method === 'credit') {
    const creditOn = mockSettings.allow_credit === true || mockSettings.allow_credit === 'true';
    if (!creditOn) {
      return Promise.reject(new Error('Udhar (credit) is turned off'));
    }
    const cid = Number(payload.customer_id);
    creditCustomer = mockCustomers.find((c) => Number(c.id) === cid);
    if (!creditCustomer) {
      return Promise.reject(new Error('Customer not found'));
    }
    if (!creditCustomer.is_active) {
      return Promise.reject(new Error('Customer is inactive and cannot place credit orders'));
    }
    const bal = computeMockCustomerSummary(creditCustomer.id).balance;
    creditBalanceAfter = Math.round((bal + total - paidNow) * 100) / 100;
    if (
      creditCustomer.credit_limit !== null &&
      creditCustomer.credit_limit > 0 &&
      creditBalanceAfter > creditCustomer.credit_limit
    ) {
      return Promise.reject(
        new Error(
          `Credit limit exceeded for ${creditCustomer.name} (limit: Rs ${creditCustomer.credit_limit}, balance: Rs ${bal}, order total: Rs ${total})`
        )
      );
    }
  }

  const created = {
    id: nextId,
    order_date: orderDate,
    order_no: nextOrderNo,
    serial_no: nextSerialNo++,
    order_type: payload.order_type,
    table_no: payload.order_type === 'dine_in' ? payload.table_no || null : null,
    customer_id: creditCustomer ? creditCustomer.id : null,
    customer_name: creditCustomer
      ? creditCustomer.name
      : payload.customer_name
      ? String(payload.customer_name).trim()
      : null,
    customer_phone:
      payload.order_type === 'delivery' ? payload.customer_phone || null : null,
    delivery_address:
      payload.order_type === 'delivery' ? payload.delivery_address || null : null,
    status: 'placed',
    subtotal,
    discount,
    tax_percent: taxPercent,
    tax_amount: taxAmount,
    service_charge: serviceCharge,
    delivery_charge: deliveryCharge,
    total,
    amount_received:
      payload.payment_method === 'credit' || payload.amount_received === undefined
        ? null
        : Number(payload.amount_received),
    payment_method: payload.payment_method || 'cash',
    payment_status:
      payload.payment_method && payload.payment_method !== 'credit' ? 'paid' : 'unpaid',
    customer_balance_after: creditBalanceAfter,
    created_by: authUser?.id || null,
    cashier_name: authUser?.name || authUser?.username || 'Cashier',
    created_at: new Date().toISOString(),
    items: resolvedItems,
  };

  mockOrders.push(created);

  if (payload.payment_method === 'credit' && paidNow > 0 && creditCustomer) {
    const openShift = mockShifts.find((s) => s.status === 'open') || mockShifts[mockShifts.length - 1];
    mockCustomerPayments.push({
      id: nextMockId(mockCustomerPayments),
      customer_id: creditCustomer.id,
      order_id: created.id,
      order_no: created.order_no,
      amount: paidNow,
      method: paidNowMethod,
      note: `Advance on Order #${created.order_no}`,
      shift_id: openShift?.id || 1,
      created_by: authUser?.id || 1,
      created_by_name: authUser?.name || 'Cashier',
      created_at: new Date().toISOString(),
      voided_at: null,
      voided_by: null,
    });
  }

  const autoPrint = mockSettings.auto_print !== false && mockSettings.auto_print !== 'false';
  if (autoPrint) {
    // Queue 2 print jobs (cashier + kitchen) starting as pending, then resolve asynchronously
    const nowIso = new Date().toISOString();
    const createdJobs = ['cashier', 'kitchen'].map((printer) => {
      const job = {
        id: nextPrintJobId++,
        order_id: created.id,
        order_no: created.order_no,
        serial_no: created.serial_no,
        printer,
        is_reprint: false,
        status: 'pending',
        retries: 0,
        last_error: null,
        created_at: nowIso,
        printed_at: null,
      };
      mockPrintJobs.push(job);
      return job;
    });

    setTimeout(() => {
      for (const job of createdJobs) {
        if (shouldFailPrinter(job.printer)) {
          job.status = 'failed';
          job.last_error = `${job.printer === 'cashier' ? 'Cashier' : 'Kitchen'
            } printer offline (simulated failure)`;
        } else {
          job.status = 'printed';
          job.last_error = null;
          job.printed_at = new Date().toISOString();
        }
      }
    }, 700);
  }

  return wait({
    ...cloneOrder(created),
    printing: autoPrint ? 'auto' : 'manual',
  });
}

function mockPrintOrder(orderId, target) {
  if (target !== 'receipt' && target !== 'kitchen') {
    return Promise.reject(new Error('target must be receipt or kitchen'));
  }
  const order = mockOrders.find((o) => Number(o.id) === Number(orderId));
  if (!order) return Promise.reject(new Error('Order not found'));
  if (order.status === 'cancelled') {
    return Promise.reject(new Error('Cancelled orders cannot be printed'));
  }
  const printer = target === 'receipt' ? 'cashier' : 'kitchen';
  const active = mockPrintJobs.find(
    (j) =>
      Number(j.order_id) === Number(orderId) &&
      j.printer === printer &&
      (j.status === 'pending' || j.status === 'printing')
  );
  if (active) {
    return wait({ ...active, order_no: order.order_no, message: 'already queued' });
  }
  const isReprint = mockPrintJobs.some(
    (j) =>
      Number(j.order_id) === Number(orderId) &&
      j.printer === printer &&
      j.status === 'printed'
  );
  const job = {
    id: nextPrintJobId++,
    order_id: order.id,
    order_no: order.order_no,
    serial_no: order.serial_no,
    printer,
    job_type: 'order',
    is_reprint: isReprint,
    status: 'pending',
    retries: 0,
    last_error: null,
    created_at: new Date().toISOString(),
    printed_at: null,
  };
  mockPrintJobs.push(job);
  setTimeout(() => {
    if (shouldFailPrinter(printer)) {
      job.status = 'failed';
      job.last_error = `${printer === 'cashier' ? 'Cashier' : 'Kitchen'} printer offline (simulated failure)`;
    } else {
      job.status = 'printed';
      job.last_error = null;
      job.printed_at = new Date().toISOString();
    }
  }, 500);
  return wait({ ...job });
}

function mockUpdateOrderStatus(id, status) {
  const index = mockOrders.findIndex((order) => Number(order.id) === Number(id));
  if (index === -1) {
    return Promise.reject(new Error('Order not found'));
  }
  const existing = mockOrders[index];
  const wasPaid = status === 'cancelled' && existing.payment_status === 'paid';
  const openShift = mockShifts.find((s) => s.status === 'open') || mockShifts[mockShifts.length - 1];
  let kitchenCancelQueued = false;
  let creditAdvanceRefunded = 0;
  if (status === 'cancelled') {
    const kitchenJobs = getJobsForOrder(existing.id).filter((j) => j.printer === 'kitchen');
    const kitchenStatus = mapMockJobStatus(kitchenJobs, 'kitchen');
    kitchenCancelQueued = kitchenStatus === 'printed' || kitchenStatus === 'printing';
    for (const j of mockPrintJobs) {
      if (
        Number(j.order_id) === Number(existing.id) &&
        (j.status === 'pending' || j.status === 'failed')
      ) {
        j.status = 'cancelled';
      }
    }
    if (existing.payment_method === 'credit') {
      for (const p of mockCustomerPayments) {
        if (Number(p.order_id) === Number(existing.id) && !p.voided_at) {
          p.voided_at = new Date().toISOString();
          p.voided_by = authUser?.id || 1;
          creditAdvanceRefunded += Number(p.amount || 0);
        }
      }
      creditAdvanceRefunded = Math.round(creditAdvanceRefunded * 100) / 100;
    }
  }
  const updated = {
    ...existing,
    status,
    ...(status === 'cancelled'
      ? { cancelled_at: new Date().toISOString(), cancelled_shift_id: openShift?.id ?? 1 }
      : {}),
  };
  mockOrders[index] = updated;
  const result = cloneOrder(updated);
  if (status === 'cancelled') {
    result.was_paid = wasPaid;
    result.kitchen_cancel_slip_queued = kitchenCancelQueued;
    result.credit_advance_refunded = creditAdvanceRefunded;
  }
  return wait(result);
}

const mockShifts = [
  {
    id: 1,
    opened_at: new Date().toISOString(),
    closed_at: null,
    status: 'open',
    opening_cash: 1000,
    closing_cash: null,
    notes: null,
  },
];

function computeMockShiftSummary(shift) {
  const createdInShift = mockOrders.filter((o) => (o.shift_id ?? 1) === shift.id);
  const cancelledInShift = mockOrders.filter(
    (o) =>
      o.status === 'cancelled' &&
      (o.payment_status === 'paid' || o.payment_status === 'refunded') &&
      (o.cancelled_shift_id ?? o.shift_id ?? 1) === shift.id
  );
  let salesTotal = 0;
  let cashSalesGross = 0;
  let cardSales = 0;
  let onlineSales = 0;
  let discountsTotal = 0;
  let ordersCount = 0;
  let cancelledCount = 0;
  for (const o of createdInShift) {
    const total = Number(o.total || 0);
    if (o.status === 'cancelled') {
      cancelledCount += 1;
      if (o.payment_method === 'cash' && (o.payment_status === 'paid' || o.payment_status === 'refunded')) {
        cashSalesGross += total;
      }
      continue;
    }
    ordersCount += 1;
    salesTotal += total;
    discountsTotal += Number(o.discount || 0);
    if (o.payment_status === 'paid') {
      if (o.payment_method === 'cash') cashSalesGross += total;
      else if (o.payment_method === 'card') cardSales += total;
      else if (o.payment_method === 'online') onlineSales += total;
    }
  }
  let cashRefunds = 0;
  let cardRefunds = 0;
  let onlineRefunds = 0;
  for (const o of cancelledInShift) {
    const total = Number(o.total || 0);
    if (o.payment_method === 'cash') cashRefunds += total;
    else if (o.payment_method === 'card') cardRefunds += total;
    else if (o.payment_method === 'online') onlineRefunds += total;
  }
  const openingCash = Number(shift.opening_cash || 0);
  const expectedCash = openingCash + cashSalesGross - cashRefunds;
  return {
    salesTotal,
    cashSalesGross,
    cashSales: cashSalesGross,
    cardSales,
    onlineSales,
    cashRefunds,
    cardRefunds,
    onlineRefunds,
    refundsTotal: cashRefunds,
    discountsTotal,
    ordersCount,
    cancelledCount,
    openingCash,
    expectedCash,
  };
}

function mockGetShiftPreview() {
  const openShift = mockShifts.find((s) => s.status === 'open') || null;
  if (!openShift) return wait({ openShift: null, summary: null });
  return wait({ openShift: { ...openShift }, summary: computeMockShiftSummary(openShift) });
}

function mockOpenShift(payload = {}) {
  const existing = mockShifts.find((s) => s.status === 'open');
  if (existing) return Promise.reject(new Error('A shift is already open'));
  const created = {
    id: mockShifts.length + 1,
    opened_at: new Date().toISOString(),
    closed_at: null,
    status: 'open',
    opening_cash: Number(payload.opening_cash ?? 0),
    closing_cash: null,
    notes: payload.notes || null,
  };
  mockShifts.push(created);
  return wait({ ...created });
}

function mockCloseShift(payload = {}) {
  const idx = mockShifts.findIndex((s) => s.status === 'open');
  if (idx === -1) return Promise.reject(new Error('No open shift to close'));
  const openShift = mockShifts[idx];
  const summary = computeMockShiftSummary(openShift);
  const closingCash = Number(payload.closing_cash ?? 0);
  const variance = closingCash - summary.expectedCash;
  const closed = {
    ...openShift,
    closed_at: new Date().toISOString(),
    status: 'closed',
    closing_cash: closingCash,
    notes: payload.notes || openShift.notes,
    sales_total: summary.salesTotal,
    cash_sales: summary.cashSalesGross,
    cash_sales_gross: summary.cashSalesGross,
    card_sales: summary.cardSales,
    online_sales: summary.onlineSales,
    refunds_total: summary.cashRefunds,
    cash_refunds: summary.cashRefunds,
    card_refunds: summary.cardRefunds,
    online_refunds: summary.onlineRefunds,
    discounts_total: summary.discountsTotal,
    orders_count: summary.ordersCount,
    cancelled_count: summary.cancelledCount,
    expected_cash: summary.expectedCash,
    variance,
    summary: { ...summary, closingCash, variance },
  };
  mockShifts[idx] = closed;
  return wait({
    shift: { ...closed },
    summary: { ...summary, expectedCash: summary.expectedCash, variance },
    print: { ok: true },
  });
}

function mockGetShifts() {
  const list = [...mockShifts]
    .reverse()
    .map((s) => {
      if (s.status === 'open') {
        const sum = computeMockShiftSummary(s);
        return {
          ...s,
          sales_total: sum.salesTotal,
          cash_sales: sum.cashSalesGross,
          cash_sales_gross: sum.cashSalesGross,
          card_sales: sum.cardSales,
          online_sales: sum.onlineSales,
          refunds_total: sum.cashRefunds,
          cash_refunds: sum.cashRefunds,
          card_refunds: sum.cardRefunds,
          online_refunds: sum.onlineRefunds,
          orders_count: sum.ordersCount,
          cancelled_count: sum.cancelledCount,
          expected_cash: sum.expectedCash,
        };
      }
      return { ...s };
    });
  return wait(list);
}

function mockUpdateOrderPayment(id, payment) {
  const index = mockOrders.findIndex((order) => Number(order.id) === Number(id));
  if (index === -1) {
    return Promise.reject(new Error('Order not found'));
  }
  mockOrders[index] = {
    ...mockOrders[index],
    ...(payment.payment_method !== undefined
      ? { payment_method: payment.payment_method }
      : {}),
    ...(payment.payment_status !== undefined
      ? { payment_status: payment.payment_status }
      : {}),
  };
  return wait(cloneOrder(mockOrders[index]));
}

function mockReprintOrder(orderId, printer) {
  const order = mockOrders.find((o) => Number(o.id) === Number(orderId));
  if (!order) {
    return Promise.reject(new Error('Order not found'));
  }
  if (printer !== 'cashier' && printer !== 'kitchen') {
    return Promise.reject(new Error('Invalid printer'));
  }

  const failed = shouldFailPrinter(printer);
  const errorMsg = failed
    ? `${printer === 'cashier' ? 'Cashier' : 'Kitchen'} printer not responding (simulated failure)`
    : null;

  const job = {
    id: nextPrintJobId++,
    order_id: order.id,
    order_no: order.order_no,
    serial_no: order.serial_no,
    printer,
    is_reprint: true,
    status: failed ? 'failed' : 'printed',
    retries: 0,
    last_error: errorMsg,
    created_at: new Date().toISOString(),
    printed_at: failed ? null : new Date().toISOString(),
  };
  mockPrintJobs.push(job);

  if (failed) {
    return new Promise((_, reject) =>
      setTimeout(() => reject(new Error(errorMsg)), 250)
    );
  }
  return wait(clonePrintJob(job));
}

function mockGetFailedPrintJobs() {
  const failed = mockPrintJobs
    .filter((job) => job.status === 'failed')
    .sort((a, b) => b.id - a.id)
    .map(clonePrintJob);
  return wait(failed);
}

function mockRetryPrintJob(jobId) {
  const job = mockPrintJobs.find((j) => Number(j.id) === Number(jobId));
  if (!job) {
    return Promise.reject(new Error('Print job not found'));
  }

  job.retries += 1;
  if (shouldFailPrinter(job.printer)) {
    job.status = 'failed';
    job.last_error = `${job.printer === 'cashier' ? 'Cashier' : 'Kitchen'
      } printer still offline (attempt #${job.retries})`;
    return new Promise((_, reject) =>
      setTimeout(() => reject(new Error(job.last_error)), 250)
    );
  }

  job.status = 'printed';
  job.last_error = null;
  job.printed_at = new Date().toISOString();
  return wait(clonePrintJob(job));
}

function cloneMenuData() {
  return {
    categories: mockMenu.categories.map((cat) => ({
      ...cat,
      items: cat.items.map((item) => ({
        ...item,
        variants: item.variants.map((v) => ({ ...v })),
      })),
    })),
    deals: mockMenu.deals.map((deal) => ({
      ...deal,
      items: [...(deal.items || [])],
    })),
  };
}

function nextMockId(list) {
  return list.length > 0 ? Math.max(...list.map((x) => Number(x.id) || 0)) + 1 : 1;
}

function mockCreateCategory(payload) {
  const name = String(payload?.name || '').trim();
  if (!name) return Promise.reject(new Error('Category name is required'));
  const duplicate = mockMenu.categories.some(
    (c) => c.name.toLowerCase() === name.toLowerCase()
  );
  if (duplicate) return Promise.reject(new Error('Category already exists'));
  const created = { id: nextMockId(mockMenu.categories), name, items: [] };
  mockMenu.categories.push(created);
  return wait({ ...created, items: [] });
}

function mockUpdateCategory(id, payload) {
  const cat = mockMenu.categories.find((c) => Number(c.id) === Number(id));
  if (!cat) return Promise.reject(new Error('Category not found'));
  const name = String(payload?.name || '').trim();
  if (!name) return Promise.reject(new Error('Category name is required'));
  cat.name = name;
  return wait({ ...cat });
}

function mockCreateMenuItem(payload) {
  const categoryId = Number(payload?.category_id);
  const category = mockMenu.categories.find((c) => Number(c.id) === categoryId);
  if (!category) return Promise.reject(new Error('Category not found'));
  const nameEn = String(payload?.name_en || '').trim();
  const namePrint = String(payload?.name_print || nameEn).trim();
  if (!nameEn) return Promise.reject(new Error('Item English name is required'));
  const allItems = mockMenu.categories.flatMap((c) => c.items);
  const allVariants = allItems.flatMap((i) => i.variants);
  let nextVarId = nextMockId(allVariants);
  const variants = (payload?.variants || []).map((v) => ({
    id: nextVarId++,
    variant_name: String(v.variant_name || 'Regular').trim(),
    price: Number(v.price) || 0,
    is_available: v.is_available !== false,
  }));
  const created = {
    id: nextMockId(allItems),
    category_id: categoryId,
    name_en: nameEn,
    name_ur: payload?.name_ur ? String(payload.name_ur).trim() : null,
    name_print: namePrint,
    is_available: payload?.is_available !== false,
    variants,
  };
  category.items.push(created);
  return wait({ ...created, variants: created.variants.map((v) => ({ ...v })) });
}

function mockUpdateMenuItem(id, payload) {
  let foundCat = null;
  let foundIdx = -1;
  for (const cat of mockMenu.categories) {
    const idx = cat.items.findIndex((i) => Number(i.id) === Number(id));
    if (idx !== -1) {
      foundCat = cat;
      foundIdx = idx;
      break;
    }
  }
  if (!foundCat) return Promise.reject(new Error('Menu item not found'));
  const existing = foundCat.items[foundIdx];
  const targetCatId = payload?.category_id ? Number(payload.category_id) : existing.category_id;
  const updated = {
    ...existing,
    category_id: targetCatId,
    name_en: payload?.name_en !== undefined ? String(payload.name_en).trim() : existing.name_en,
    name_ur: payload?.name_ur !== undefined ? (String(payload.name_ur).trim() || null) : existing.name_ur,
    name_print: payload?.name_print !== undefined ? String(payload.name_print).trim() : existing.name_print,
    is_available: payload?.is_available !== undefined ? Boolean(payload.is_available) : existing.is_available,
  };
  if (Array.isArray(payload?.variants)) {
    const allVariants = mockMenu.categories.flatMap((c) => c.items.flatMap((i) => i.variants));
    let nextVarId = nextMockId(allVariants);
    updated.variants = payload.variants.map((v) => ({
      id: v.id || nextVarId++,
      variant_name: String(v.variant_name || 'Regular').trim(),
      price: Number(v.price) || 0,
      is_available: v.is_available !== false,
    }));
  }
  if (targetCatId !== existing.category_id) {
    const destCat = mockMenu.categories.find((c) => Number(c.id) === targetCatId);
    if (!destCat) return Promise.reject(new Error('Target category not found'));
    foundCat.items.splice(foundIdx, 1);
    destCat.items.push(updated);
  } else {
    foundCat.items[foundIdx] = updated;
  }
  return wait({ ...updated, variants: updated.variants.map((v) => ({ ...v })) });
}

function mockDeleteMenuItem(id) {
  for (const cat of mockMenu.categories) {
    const idx = cat.items.findIndex((i) => Number(i.id) === Number(id));
    if (idx !== -1) {
      cat.items.splice(idx, 1);
      return wait({ ok: true, id: Number(id) });
    }
  }
  return Promise.reject(new Error('Menu item not found'));
}

function mockToggleMenuItemAvailability(id, is_available) {
  for (const cat of mockMenu.categories) {
    const item = cat.items.find((i) => Number(i.id) === Number(id));
    if (item) {
      item.is_available = Boolean(is_available);
      return wait({ ...item });
    }
  }
  return Promise.reject(new Error('Menu item not found'));
}

function mockCreateVariant(menuItemId, payload) {
  for (const cat of mockMenu.categories) {
    const item = cat.items.find((i) => Number(i.id) === Number(menuItemId));
    if (item) {
      const allVariants = mockMenu.categories.flatMap((c) => c.items.flatMap((i) => i.variants));
      const created = {
        id: nextMockId(allVariants),
        variant_name: String(payload?.variant_name || 'Regular').trim(),
        price: Number(payload?.price) || 0,
        is_available: payload?.is_available !== false,
      };
      item.variants.push(created);
      return wait({ ...created });
    }
  }
  return Promise.reject(new Error('Menu item not found'));
}

function mockUpdateVariant(id, payload) {
  for (const cat of mockMenu.categories) {
    for (const item of cat.items) {
      const variant = item.variants.find((v) => Number(v.id) === Number(id));
      if (variant) {
        if (payload?.variant_name !== undefined) {
          variant.variant_name = String(payload.variant_name).trim();
        }
        if (payload?.price !== undefined) {
          variant.price = Math.max(0, Number(payload.price) || 0);
        }
        if (payload?.is_available !== undefined) {
          variant.is_available = Boolean(payload.is_available);
        }
        return wait({ ...variant });
      }
    }
  }
  return Promise.reject(new Error('Variant not found'));
}

function mockCreateDeal(payload) {
  const name = String(payload?.name || '').trim();
  if (!name) return Promise.reject(new Error('Deal name is required'));
  const created = {
    id: nextMockId(mockMenu.deals),
    name,
    name_ur: payload?.name_ur ? String(payload.name_ur).trim() : null,
    price: Math.max(0, Number(payload?.price) || 0),
    is_available: payload?.is_available !== false,
    items: (payload?.items || []).map((s) => String(s).trim()).filter(Boolean),
  };
  mockMenu.deals.push(created);
  return wait({ ...created, items: [...created.items] });
}

function mockUpdateDeal(id, payload) {
  const deal = mockMenu.deals.find((d) => Number(d.id) === Number(id));
  if (!deal) return Promise.reject(new Error('Deal not found'));
  if (payload?.name !== undefined) deal.name = String(payload.name).trim();
  if (payload?.name_ur !== undefined) deal.name_ur = String(payload.name_ur).trim() || null;
  if (payload?.price !== undefined) deal.price = Math.max(0, Number(payload.price) || 0);
  if (payload?.is_available !== undefined) deal.is_available = Boolean(payload.is_available);
  if (Array.isArray(payload?.items)) {
    deal.items = payload.items.map((s) => String(s).trim()).filter(Boolean);
  }
  return wait({ ...deal, items: [...deal.items] });
}

function mockCreateSupplier(payload) {
  const name = String(payload?.name || '').trim();
  if (!name) return Promise.reject(new Error('Supplier name is required'));
  const created = {
    id: nextMockId(mockSuppliers),
    name,
    phone: String(payload?.phone || '').trim() || null,
    notes: String(payload?.notes || '').trim() || null,
  };
  mockSuppliers.push(created);
  return wait({ ...created });
}

function mockUpdateSupplier(id, payload) {
  const supplier = mockSuppliers.find((s) => Number(s.id) === Number(id));
  if (!supplier) return Promise.reject(new Error('Supplier not found'));
  if (payload?.name !== undefined) supplier.name = String(payload.name).trim();
  if (payload?.phone !== undefined) supplier.phone = String(payload.phone).trim() || null;
  if (payload?.notes !== undefined) supplier.notes = String(payload.notes).trim() || null;
  return wait({ ...supplier });
}

function mockGetPurchases({ from, to, supplier_id } = {}) {
  const filtered = mockPurchasesList
    .filter((p) => {
      if (from && p.purchase_date < from) return false;
      if (to && p.purchase_date > to) return false;
      if (supplier_id && Number(p.supplier_id) !== Number(supplier_id)) return false;
      return true;
    })
    .sort((a, b) => (b.purchase_date || '').localeCompare(a.purchase_date || '') || b.id - a.id)
    .map((p) => ({
      ...p,
      items: (p.items || []).map((it) => ({ ...it })),
    }));
  return wait({
    suppliers: mockSuppliers.map((s) => ({ ...s })),
    purchases: filtered,
  });
}

function mockGetPurchase(id) {
  const found = mockPurchasesList.find((p) => Number(p.id) === Number(id));
  if (!found) return Promise.reject(new Error('Purchase not found'));
  const supplier = mockSuppliers.find((s) => Number(s.id) === Number(found.supplier_id));
  return wait({
    ...found,
    supplier_name: supplier?.name || 'Unknown Supplier',
    items: (found.items || []).map((it) => ({ ...it })),
  });
}

function mockCreatePurchase(payload) {
  const items = (payload?.items || [])
    .map((it) => ({
      item_name: String(it.item_name || '').trim(),
      qty: Number(it.qty) || 0,
      unit: String(it.unit || 'kg').trim() || 'pcs',
      unit_cost: Number(it.unit_cost) || 0,
    }))
    .filter((it) => it.item_name && it.qty > 0);
  if (items.length === 0) {
    return Promise.reject(new Error('At least one valid purchase item is required'));
  }
  const totalAmount = items.reduce((sum, it) => sum + it.qty * it.unit_cost, 0);
  const created = {
    id: nextMockId(mockPurchasesList),
    supplier_id: payload?.supplier_id ? Number(payload.supplier_id) : null,
    purchase_date: payload?.purchase_date || getLocalDateString(),
    total_amount: totalAmount,
    paid_amount: Math.max(0, Number(payload?.paid_amount ?? totalAmount) || 0),
    notes: String(payload?.notes || '').trim() || null,
    items,
  };
  mockPurchasesList.push(created);
  extraPurchaseIds.add(created.id);
  return wait({ ...created, items: created.items.map((it) => ({ ...it })) });
}

function mockDeletePurchase(id) {
  const idx = mockPurchasesList.findIndex((p) => Number(p.id) === Number(id));
  if (idx === -1) return Promise.reject(new Error('Purchase not found'));
  const [removed] = mockPurchasesList.splice(idx, 1);
  extraPurchaseIds.delete(removed.id);
  return wait({ ok: true, id: Number(id), deleted: removed });
}

function mockGetPurchaseItemNames() {
  const names = new Set();
  for (const p of mockPurchasesList) {
    for (const it of p.items || []) {
      if (it.item_name) names.add(it.item_name.trim());
    }
  }
  for (const row of reportsExtra.purchase_items || []) {
    if (row.item_name) names.add(row.item_name.trim());
  }
  return wait(Array.from(names).sort((a, b) => a.localeCompare(b)));
}

function mockGetExpenses({ from, to } = {}) {
  const filtered = mockExpenses
    .filter((e) => {
      if (from && e.expense_date < from) return false;
      if (to && e.expense_date > to) return false;
      return true;
    })
    .sort((a, b) => (b.expense_date || '').localeCompare(a.expense_date || '') || b.id - a.id)
    .map((e) => ({ ...e }));
  return wait(filtered);
}

function mockCreateExpense(payload) {
  const title = String(payload?.title || '').trim();
  const amount = Number(payload?.amount);
  if (!title) return Promise.reject(new Error('Expense title is required'));
  if (Number.isNaN(amount) || amount < 0) {
    return Promise.reject(new Error('Expense amount must be >= 0'));
  }
  const created = {
    id: nextMockId(mockExpenses),
    title,
    amount,
    expense_date: payload?.expense_date || getLocalDateString(),
    notes: String(payload?.notes || '').trim() || null,
  };
  mockExpenses.push(created);
  extraExpenseIds.add(created.id);
  return wait({ ...created });
}

function mockDeleteExpense(id) {
  const idx = mockExpenses.findIndex((e) => Number(e.id) === Number(id));
  if (idx === -1) return Promise.reject(new Error('Expense not found'));
  const [removed] = mockExpenses.splice(idx, 1);
  extraExpenseIds.delete(removed.id);
  return wait({ ok: true, id: Number(id), deleted: removed });
}

function mockGetMonthlyReport(arg) {
  const byMonth = new Map();
  for (const row of reportsExtra.monthly || []) {
    byMonth.set(row.month, { ...row });
  }
  for (const p of mockPurchasesList) {
    if (!extraPurchaseIds.has(p.id) || !p.purchase_date) continue;
    const monthKey = `${p.purchase_date.slice(0, 7)}-01`;
    const row = byMonth.get(monthKey) || {
      month: monthKey,
      orders: 0,
      sales: 0,
      purchases: 0,
      expenses: 0,
      profit: 0,
    };
    row.purchases += Number(p.total_amount || 0);
    row.profit = row.sales - row.purchases - row.expenses;
    byMonth.set(monthKey, row);
  }
  for (const e of mockExpenses) {
    if (!extraExpenseIds.has(e.id) || !e.expense_date) continue;
    const monthKey = `${e.expense_date.slice(0, 7)}-01`;
    const row = byMonth.get(monthKey) || {
      month: monthKey,
      orders: 0,
      sales: 0,
      purchases: 0,
      expenses: 0,
      profit: 0,
    };
    row.expenses += Number(e.amount || 0);
    row.profit = row.sales - row.purchases - row.expenses;
    byMonth.set(monthKey, row);
  }
  let list = Array.from(byMonth.values()).sort((a, b) => a.month.localeCompare(b.month));
  if (arg && typeof arg === 'object') {
    const fromMonth = arg.from ? `${String(arg.from).slice(0, 7)}-01` : '';
    const toMonth = arg.to ? `${String(arg.to).slice(0, 7)}-01` : '';
    if (fromMonth) list = list.filter((r) => r.month >= fromMonth);
    if (toMonth) list = list.filter((r) => r.month <= toMonth);
  } else if (arg) {
    const prefix = String(arg);
    list = list.filter((r) => r.month.startsWith(prefix));
  }
  return wait(list);
}

function mockGetPurchaseItemsReport({ month, from, to } = {}) {
  const targetMonth = month ? `${String(month).slice(0, 7)}-01` : null;
  const rowsMap = new Map();
  for (const row of reportsExtra.purchase_items || []) {
    if (targetMonth && row.month !== targetMonth) continue;
    if (from && row.month < `${from.slice(0, 7)}-01`) continue;
    if (to && row.month > `${to.slice(0, 7)}-01`) continue;
    const key = `${row.month}|${row.item_name.trim().toLowerCase()}|${row.unit}`;
    rowsMap.set(key, { ...row });
  }
  for (const p of mockPurchasesList) {
    if (!extraPurchaseIds.has(p.id) || !p.purchase_date) continue;
    const pMonth = `${p.purchase_date.slice(0, 7)}-01`;
    if (targetMonth && pMonth !== targetMonth) continue;
    if (from && p.purchase_date < from) continue;
    if (to && p.purchase_date > to) continue;
    for (const it of p.items || []) {
      const key = `${pMonth}|${it.item_name.trim().toLowerCase()}|${it.unit}`;
      const existing = rowsMap.get(key) || {
        month: pMonth,
        item_name: it.item_name.trim(),
        unit: it.unit,
        qty: 0,
        amount: 0,
      };
      existing.qty += Number(it.qty || 0);
      existing.amount += Number(it.qty || 0) * Number(it.unit_cost || 0);
      rowsMap.set(key, existing);
    }
  }
  return wait(
    Array.from(rowsMap.values()).sort((a, b) => b.amount - a.amount)
  );
}

function computeMockCustomerSummary(customerId) {
  const creditOrdersTotal = mockOrders
    .filter(
      (o) =>
        Number(o.customer_id) === Number(customerId) &&
        o.payment_method === 'credit' &&
        o.status !== 'cancelled'
    )
    .reduce((sum, o) => sum + Number(o.total || 0), 0);
  const paymentsTotal = mockCustomerPayments
    .filter((p) => Number(p.customer_id) === Number(customerId) && !p.voided_at)
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const balance = Math.round((creditOrdersTotal - paymentsTotal) * 100) / 100;
  return {
    credit_orders_total: Math.round(creditOrdersTotal * 100) / 100,
    payments_total: Math.round(paymentsTotal * 100) / 100,
    balance,
  };
}

function mockGetCustomers({ active, q } = {}) {
  let list = mockCustomers.map((c) => ({ ...c, ...computeMockCustomerSummary(c.id) }));
  if (active === true || active === 'true') list = list.filter((c) => c.is_active);
  if (active === false || active === 'false') list = list.filter((c) => !c.is_active);
  if (q && String(q).trim()) {
    const needle = String(q).trim().toLowerCase();
    list = list.filter(
      (c) =>
        c.name.toLowerCase().includes(needle) ||
        c.phone.toLowerCase().includes(needle)
    );
  }
  list.sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name));
  return wait(list);
}

function mockCreateCustomer(payload = {}) {
  const name = String(payload.name || '').trim();
  const phone = String(payload.phone || '').trim();
  if (!name) return Promise.reject(new Error('name is required'));
  if (!phone) return Promise.reject(new Error('phone is required'));
  if (authUser?.role !== 'admin' && payload.credit_limit !== undefined && payload.credit_limit !== null && payload.credit_limit !== '') {
    return Promise.reject(new Error('Only admin can set a credit limit'));
  }
  if (mockCustomers.some((c) => c.is_active && c.phone === phone)) {
    return Promise.reject(new Error('An active customer with this phone number already exists'));
  }
  const limitNum =
    authUser?.role === 'admin' && payload.credit_limit !== undefined && payload.credit_limit !== null && payload.credit_limit !== ''
      ? Number(payload.credit_limit)
      : null;
  const created = {
    id: nextMockId(mockCustomers),
    name,
    phone,
    credit_limit: limitNum && limitNum > 0 ? limitNum : null,
    is_active: true,
    created_at: new Date().toISOString(),
    created_by: authUser?.id || 1,
  };
  mockCustomers.push(created);
  return wait({ ...created, credit_orders_total: 0, payments_total: 0, balance: 0 });
}

function mockUpdateCustomer(id, payload = {}) {
  const target = mockCustomers.find((c) => Number(c.id) === Number(id));
  if (!target) return Promise.reject(new Error('Customer not found'));
  if (payload.name !== undefined) target.name = String(payload.name).trim();
  if (payload.phone !== undefined) target.phone = String(payload.phone).trim();
  if (payload.credit_limit !== undefined) {
    const n = payload.credit_limit === null || payload.credit_limit === '' ? null : Number(payload.credit_limit);
    target.credit_limit = n && n > 0 ? n : null;
  }
  if (payload.is_active !== undefined) target.is_active = Boolean(payload.is_active);
  return wait({ ...target, ...computeMockCustomerSummary(target.id) });
}

function mockGetCustomer(id) {
  const target = mockCustomers.find((c) => Number(c.id) === Number(id));
  if (!target) return Promise.reject(new Error('Customer not found'));
  const credit_orders = mockOrders
    .filter((o) => Number(o.customer_id) === Number(id) && o.payment_method === 'credit')
    .sort((a, b) => Number(b.id) - Number(a.id))
    .map(cloneOrder);
  const payments = mockCustomerPayments
    .filter((p) => Number(p.customer_id) === Number(id))
    .sort((a, b) => Number(b.id) - Number(a.id))
    .map((p) => ({
      order_id: p.order_id ?? null,
      order_no: p.order_no ?? null,
      ...p,
    }));
  return wait({ ...target, ...computeMockCustomerSummary(target.id), credit_orders, payments });
}

function mockRecordCustomerPayment(customerId, payload = {}) {
  const target = mockCustomers.find((c) => Number(c.id) === Number(customerId));
  if (!target) return Promise.reject(new Error('Customer not found'));
  const amount = Number(payload.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return Promise.reject(new Error('amount must be greater than 0'));
  }
  const summary = computeMockCustomerSummary(customerId);
  if (summary.balance <= 0) {
    return Promise.reject(new Error('Customer has no remaining balance to collect'));
  }
  if (amount > summary.balance) {
    return Promise.reject(
      new Error(`Payment amount (Rs ${amount}) cannot exceed remaining balance (Rs ${summary.balance})`)
    );
  }
  const openShift = mockShifts.find((s) => s.status === 'open') || mockShifts[mockShifts.length - 1];
  const payment = {
    id: nextMockId(mockCustomerPayments),
    customer_id: Number(customerId),
    amount,
    method: payload.method || 'cash',
    note: payload.note ? String(payload.note).trim() : null,
    shift_id: openShift?.id || 1,
    created_by: authUser?.id || 1,
    created_by_name: authUser?.name || 'Staff',
    created_at: new Date().toISOString(),
    voided_at: null,
    voided_by: null,
  };
  mockCustomerPayments.push(payment);
  return wait({
    payment,
    customer_id: Number(customerId),
    balance_before: summary.balance,
    balance_after: Math.round((summary.balance - amount) * 100) / 100,
  });
}

function mockVoidCustomerPayment(paymentId) {
  const p = mockCustomerPayments.find((row) => Number(row.id) === Number(paymentId));
  if (!p) return Promise.reject(new Error('Payment not found'));
  if (p.voided_at) return Promise.reject(new Error('Payment is already voided'));
  const openShift = mockShifts.find((s) => s.status === 'open');
  if (!openShift || openShift.id !== p.shift_id) {
    return Promise.reject(new Error('Payment belongs to a closed shift'));
  }
  p.voided_at = new Date().toISOString();
  p.voided_by = authUser?.id || 1;
  return wait({ payment: { ...p }, balance_after: computeMockCustomerSummary(p.customer_id).balance });
}

function mockGetCreditReport({ as_of } = {}) {
  const customers = mockCustomers
    .map((c) => {
      const summary = computeMockCustomerSummary(c.id);
      return {
        id: c.id,
        name: c.name,
        phone: c.phone,
        credit_limit: c.credit_limit,
        is_active: c.is_active,
        ...summary,
        oldest_credit_order_date: null,
        last_payment_date: null,
      };
    })
    .filter((c) => c.balance > 0)
    .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name));
  const outstanding_total = Math.round(customers.reduce((s, c) => s + c.balance, 0) * 100) / 100;
  return wait({ as_of: as_of || null, outstanding_total, customers_count: customers.length, customers });
}

function mockUpdateSettings(payload) {
  const nextAllowCredit =
    payload?.allow_credit === undefined
      ? Boolean(mockSettings.allow_credit)
      : Boolean(payload.allow_credit);
  const nextAutoPrint =
    payload?.auto_print === undefined
      ? Boolean(mockSettings.auto_print)
      : Boolean(payload.auto_print);
  mockSettings = {
    ...mockSettings,
    ...payload,
    tax_percent: Math.max(0, Number(payload?.tax_percent ?? mockSettings.tax_percent) || 0),
    service_charge_percent: Math.max(
      0,
      Number(payload?.service_charge_percent ?? mockSettings.service_charge_percent) || 0
    ),
    delivery_charge: Math.max(0, Number(payload?.delivery_charge ?? mockSettings.delivery_charge) || 0),
    allow_credit: nextAllowCredit,
    auto_print: nextAutoPrint,
  };
  return wait({ ...mockSettings });
}

function mockCreateUser(payload) {
  const name = String(payload?.name || '').trim();
  const username = String(payload?.username || '').trim().toLowerCase();
  const password = String(payload?.password || '');
  if (!name || !username) {
    return Promise.reject(new Error('Name and username are required'));
  }
  if (password.length < 8) {
    return Promise.reject(new Error('Password must be at least 8 characters'));
  }
  if (mockUsers.some((u) => u.username.toLowerCase() === username)) {
    return Promise.reject(new Error('Username already exists'));
  }
  const created = {
    id: nextMockId(mockUsers),
    name,
    username,
    role: payload?.role === 'admin' ? 'admin' : 'cashier',
    is_active: payload?.is_active !== false,
    created_at: new Date().toISOString(),
  };
  mockUsers.push(created);
  mockUserPasswords.set(Number(created.id), password);
  return wait({ ...created });
}

function isLastActiveAdmin(userId) {
  const target = mockUsers.find((u) => Number(u.id) === Number(userId));
  if (!target || target.role !== 'admin' || !target.is_active) return false;
  const activeAdmins = mockUsers.filter((u) => u.role === 'admin' && u.is_active);
  return activeAdmins.length <= 1;
}

function mockUpdateUser(id, payload) {
  const user = mockUsers.find((u) => Number(u.id) === Number(id));
  if (!user) return Promise.reject(new Error('User not found'));

  if (payload?.username !== undefined) {
    const cleanUsername = String(payload.username).trim().toLowerCase();
    if (!cleanUsername) return Promise.reject(new Error('Username is required'));
    const dup = mockUsers.some(
      (u) => Number(u.id) !== Number(id) && u.username.toLowerCase() === cleanUsername
    );
    if (dup) return Promise.reject(new Error('Username already exists'));
    user.username = cleanUsername;
  }

  const nextRole = payload?.role !== undefined ? (payload.role === 'admin' ? 'admin' : 'cashier') : user.role;
  const nextActive = payload?.is_active !== undefined ? Boolean(payload.is_active) : user.is_active;

  if (isLastActiveAdmin(id) && (nextRole !== 'admin' || !nextActive)) {
    return Promise.reject(
      new Error('Cannot deactivate or demote the last active admin account.')
    );
  }
  if (authUser && Number(authUser.id) === Number(id) && !nextActive) {
    return Promise.reject(new Error('You cannot deactivate your own logged-in account.'));
  }

  if (payload?.name !== undefined) {
    const cleanName = String(payload.name).trim();
    if (!cleanName) return Promise.reject(new Error('Name is required'));
    user.name = cleanName;
  }
  user.role = nextRole;
  user.is_active = nextActive;

  if (authUser && Number(authUser.id) === Number(id)) {
    setAuthSession(authToken, {
      id: user.id,
      name: user.name,
      username: user.username,
      role: user.role,
    });
  }

  return wait({ ...user });
}

function mockResetUserPassword(id, newPassword) {
  const user = mockUsers.find((u) => Number(u.id) === Number(id));
  if (!user) return Promise.reject(new Error('User not found'));
  const pw = String(newPassword || '');
  if (pw.length < 8) {
    return Promise.reject(new Error('Password must be at least 8 characters'));
  }
  mockUserPasswords.set(Number(user.id), pw);
  return wait({ ok: true });
}

function mockDeleteUser(id) {
  const idx = mockUsers.findIndex((u) => Number(u.id) === Number(id));
  if (idx === -1) return Promise.reject(new Error('User not found'));

  if (authUser && Number(authUser.id) === Number(id)) {
    return Promise.reject(new Error('You cannot remove your own logged-in account.'));
  }
  if (isLastActiveAdmin(id)) {
    return Promise.reject(new Error('Cannot remove the last active admin account.'));
  }

  const hasOrders = mockOrders.some((o) => Number(o.created_by) === Number(id));
  if (hasOrders) {
    mockUsers[idx].is_active = false;
    return wait({ deleted: false, deactivated: true });
  }

  mockUsers.splice(idx, 1);
  mockUserPasswords.delete(Number(id));
  return wait({ deleted: true, deactivated: false });
}

function mockChangePassword(oldPassword, newPassword) {
  if (!authUser) return Promise.reject(new Error('Login required'));
  const current = mockUserPasswords.get(Number(authUser.id));
  if (current !== oldPassword) {
    return Promise.reject(new Error('Current password is incorrect'));
  }
  if (!newPassword || String(newPassword).length < 8) {
    return Promise.reject(new Error('New password must be at least 8 characters'));
  }
  mockUserPasswords.set(Number(authUser.id), String(newPassword));
  return wait({ ok: true });
}

function mockGetCashierSalesReport({ from, to } = {}) {
  if (from && to && from.slice(0, 7) === to.slice(0, 7)) {
    const ym = from.slice(0, 7);
    const [y, m] = ym.split('-').map(Number);
    const lastDay = y && m ? `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}` : '';
    const preset = reportsExtra.cashier_sales_by_month?.[ym];
    if (preset && from === `${ym}-01` && to === lastDay) {
      return wait(preset.map((r) => ({ ...r })));
    }
  }

  const byCashier = new Map();
  for (const order of mockOrders) {
    if (from && order.order_date < from) continue;
    if (to && order.order_date > to) continue;
    const userId = order.created_by ?? null;
    const cashierName = order.cashier_name || 'Unassigned';
    const key = userId !== null ? `id:${userId}` : `name:${cashierName}`;
    const entry = byCashier.get(key) || {
      user_id: userId,
      cashier_name: cashierName,
      orders: 0,
      sales: 0,
      cancelled: 0,
    };
    if (order.status === 'cancelled') {
      entry.cancelled += 1;
    } else {
      entry.orders += 1;
      entry.sales += Number(order.total || 0);
    }
    byCashier.set(key, entry);
  }

  return wait(
    Array.from(byCashier.values()).sort((a, b) => b.sales - a.sales)
  );
}

async function request(method, path, body) {
  const token = authToken || localStorage.getItem(TOKEN_STORAGE_KEY);
  const res = await fetch(`/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  if (res.status === 401 && path !== '/auth/login') {
    notifyUnauthorized();
  }

  if (!res.ok) {
    const err = new Error((await res.json().catch(() => ({}))).error || res.statusText);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export const api = {
  isMock: USE_MOCK,
  getAuthToken: () => authToken,
  getAuthUser: () => authUser,
  onUnauthorized: (handler) => {
    unauthorizedHandler = handler;
    return () => {
      if (unauthorizedHandler === handler) unauthorizedHandler = null;
    };
  },
  login: async (username, password) => {
    if (USE_MOCK) return mockLogin(username, password);
    const data = await request('POST', '/auth/login', { username, password });
    setAuthSession(data.token, data.user);
    return data;
  },
  getMe: async () => {
    if (USE_MOCK) return mockGetMe();
    const user = await request('GET', '/auth/me');
    setAuthSession(authToken, user);
    return user;
  },
  logout: () => {
    clearAuthSession();
  },
  getMockPrintFailMode: () => mockPrintFailMode,
  setMockPrintFailMode: (mode) => {
    mockPrintFailMode = mode;
  },
  getMenu: () => (USE_MOCK ? wait(cloneMenuData()) : request('GET', '/menu')),
  createCategory: (payload) =>
    USE_MOCK ? mockCreateCategory(payload) : request('POST', '/categories', payload),
  updateCategory: (id, payload) =>
    USE_MOCK ? mockUpdateCategory(id, payload) : request('PUT', `/categories/${id}`, payload),
  createMenuItem: (payload) =>
    USE_MOCK ? mockCreateMenuItem(payload) : request('POST', '/menu-items', payload),
  updateMenuItem: (id, payload) =>
    USE_MOCK ? mockUpdateMenuItem(id, payload) : request('PUT', `/menu-items/${id}`, payload),
  deleteMenuItem: (id) =>
    USE_MOCK ? mockDeleteMenuItem(id) : request('DELETE', `/menu-items/${id}`),
  toggleMenuItemAvailability: (id, is_available) =>
    USE_MOCK
      ? mockToggleMenuItemAvailability(id, is_available)
      : request('PATCH', `/menu-items/${id}/availability`, { is_available }),
  createVariant: (menuItemId, payload) =>
    USE_MOCK
      ? mockCreateVariant(menuItemId, payload)
      : request('POST', `/menu-items/${menuItemId}/variants`, payload),
  updateVariant: (id, payload) =>
    USE_MOCK ? mockUpdateVariant(id, payload) : request('PUT', `/variants/${id}`, payload),
  getDeals: () =>
    USE_MOCK ? wait(cloneMenuData().deals) : request('GET', '/deals'),
  createDeal: (payload) =>
    USE_MOCK ? mockCreateDeal(payload) : request('POST', '/deals', payload),
  updateDeal: (id, payload) =>
    USE_MOCK ? mockUpdateDeal(id, payload) : request('PUT', `/deals/${id}`, payload),
  getOrders: (params = {}) => {
    if (USE_MOCK) return mockGetOrders(params);
    const qs = new URLSearchParams();
    if (params.date) qs.set('date', params.date);
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    if (params.status) qs.set('status', params.status);
    if (params.type) qs.set('type', params.type);
    if (params.payment_status) qs.set('payment_status', params.payment_status);
    if (params.payment_method) qs.set('payment_method', params.payment_method);
    if (params.cashier_id) qs.set('cashier_id', params.cashier_id);
    const query = qs.toString();
    return request('GET', `/orders${query ? `?${query}` : ''}`);
  },
  getOrder: (id) =>
    USE_MOCK ? mockGetOrder(id) : request('GET', `/orders/${id}`),
  createOrder: (order) =>
    USE_MOCK ? mockCreateOrder(order) : request('POST', '/orders', order),
  updateOrderStatus: (id, status) =>
    USE_MOCK
      ? mockUpdateOrderStatus(id, status)
      : request('PATCH', `/orders/${id}/status`, { status }),
  updateOrderPayment: (id, payment) =>
    USE_MOCK
      ? mockUpdateOrderPayment(id, payment)
      : request('PATCH', `/orders/${id}/payment`, payment),
  printOrder: (orderId, target) =>
    USE_MOCK
      ? mockPrintOrder(orderId, target)
      : request('POST', `/orders/${orderId}/print`, { target }),
  reprintOrder: (orderId, printer) =>
    USE_MOCK
      ? mockReprintOrder(orderId, printer)
      : request('POST', `/orders/${orderId}/reprint`, { printer }),
  getFailedPrintJobs: () =>
    USE_MOCK
      ? mockGetFailedPrintJobs()
      : request('GET', '/print-jobs?status=failed'),
  retryPrintJob: (jobId) =>
    USE_MOCK
      ? mockRetryPrintJob(jobId)
      : request('POST', `/print-jobs/${jobId}/retry`),
  verifyAdminPin: (pin) => {
    if (USE_MOCK) {
      return String(pin).trim() === MOCK_ADMIN_PIN
        ? wait({ ok: true })
        : new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Incorrect admin PIN')), 150)
        );
    }
    return request('POST', '/auth/verify-pin', { pin });
  },
  getSalesReport: (params = {}) => {
    if (USE_MOCK) {
      return wait({
        ...reports,
        top_items: reportsExtra.top_items || reports.top_items,
      });
    }
    const qs = new URLSearchParams();
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    if (params.group) qs.set('group', params.group);
    const query = qs.toString();
    return request('GET', `/reports/sales${query ? `?${query}` : ''}`);
  },
  getTopItemsReport: (params = {}) => {
    if (USE_MOCK) return wait(reportsExtra.top_items || reports.top_items);
    const qs = new URLSearchParams();
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    const query = qs.toString();
    return request('GET', `/reports/top-items${query ? `?${query}` : ''}`);
  },
  getMonthlyReport: (arg) => {
    if (USE_MOCK) return mockGetMonthlyReport(arg);
    const params =
      arg && typeof arg === 'object'
        ? arg
        : arg
          ? { from: `${arg}-01-01`, to: `${arg}-12-31` }
          : {};
    const qs = new URLSearchParams();
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    const query = qs.toString();
    return request('GET', `/reports/monthly${query ? `?${query}` : ''}`);
  },
  getPurchaseItemsReport: (params = {}) => {
    if (USE_MOCK) return mockGetPurchaseItemsReport(params);
    const qs = new URLSearchParams();
    let from = params.from;
    let to = params.to;
    if (!from && !to && params.month) {
      const ym = String(params.month).slice(0, 7);
      const [y, m] = ym.split('-').map(Number);
      if (y && m) {
        from = `${ym}-01`;
        const lastDay = new Date(y, m, 0).getDate();
        to = `${ym}-${String(lastDay).padStart(2, '0')}`;
      }
    }
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    const query = qs.toString();
    return request('GET', `/reports/purchase-items${query ? `?${query}` : ''}`);
  },
  getPurchasesReport: (params = {}) => {
    if (USE_MOCK) return wait(reports.daily_purchases || []);
    const qs = new URLSearchParams();
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    const query = qs.toString();
    return request('GET', `/reports/purchases${query ? `?${query}` : ''}`);
  },
  getShiftPreview: () =>
    USE_MOCK ? mockGetShiftPreview() : request('GET', '/shifts/preview'),
  openShift: (payload) =>
    USE_MOCK ? mockOpenShift(payload) : request('POST', '/shifts/open', payload),
  closeShift: (payload) =>
    USE_MOCK ? mockCloseShift(payload) : request('POST', '/shifts/close', payload),
  getShifts: () =>
    USE_MOCK ? mockGetShifts() : request('GET', '/shifts'),
  getProfitReport: (params = {}) => {
    if (USE_MOCK) return mockGetMonthlyReport(params.year);
    const qs = new URLSearchParams();
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    const query = qs.toString();
    return request('GET', `/reports/profit${query ? `?${query}` : ''}`);
  },
  getCashierSalesReport: (params = {}) => {
    if (USE_MOCK) return mockGetCashierSalesReport(params);
    const qs = new URLSearchParams();
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    const query = qs.toString();
    return request('GET', `/reports/cashier-sales${query ? `?${query}` : ''}`);
  },
  getSuppliers: () =>
    USE_MOCK ? wait(mockSuppliers.map((s) => ({ ...s }))) : request('GET', '/suppliers'),
  createSupplier: (payload) =>
    USE_MOCK ? mockCreateSupplier(payload) : request('POST', '/suppliers', payload),
  updateSupplier: (id, payload) =>
    USE_MOCK ? mockUpdateSupplier(id, payload) : request('PUT', `/suppliers/${id}`, payload),
  getPurchases: (params = {}) => {
    if (USE_MOCK) return mockGetPurchases(params);
    const qs = new URLSearchParams();
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    if (params.supplier_id) qs.set('supplier_id', params.supplier_id);
    const query = qs.toString();
    return request('GET', `/purchases${query ? `?${query}` : ''}`);
  },
  getPurchase: (id) =>
    USE_MOCK ? mockGetPurchase(id) : request('GET', `/purchases/${id}`),
  createPurchase: (payload) =>
    USE_MOCK ? mockCreatePurchase(payload) : request('POST', '/purchases', payload),
  deletePurchase: (id) =>
    USE_MOCK ? mockDeletePurchase(id) : request('DELETE', `/purchases/${id}`),
  getPurchaseItemNames: () =>
    USE_MOCK ? mockGetPurchaseItemNames() : request('GET', '/purchase-item-names'),
  getExpenses: (params = {}) => {
    if (USE_MOCK) return mockGetExpenses(params);
    const qs = new URLSearchParams();
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    const query = qs.toString();
    return request('GET', `/expenses${query ? `?${query}` : ''}`);
  },
  createExpense: (payload) =>
    USE_MOCK ? mockCreateExpense(payload) : request('POST', '/expenses', payload),
  deleteExpense: (id) =>
    USE_MOCK ? mockDeleteExpense(id) : request('DELETE', `/expenses/${id}`),
  getPublicSettings: () =>
    USE_MOCK
      ? wait({
          allow_credit:
            mockSettings.allow_credit === true || mockSettings.allow_credit === 'true',
          tax_percent: Math.max(0, Number(mockSettings.tax_percent) || 0),
          service_charge_percent: Math.max(
            0,
            Number(mockSettings.service_charge_percent) || 0
          ),
          delivery_charge: Math.max(0, Number(mockSettings.delivery_charge) || 0),
          auto_print:
            mockSettings.auto_print !== false && mockSettings.auto_print !== 'false',
        })
      : request('GET', '/settings/public'),
  getCustomers: (params = {}) => {
    if (USE_MOCK) return mockGetCustomers(params);
    const qs = new URLSearchParams();
    if (params.active !== undefined && params.active !== '') qs.set('active', String(params.active));
    if (params.q !== undefined && String(params.q).trim() !== '') qs.set('q', String(params.q).trim());
    const query = qs.toString();
    return request('GET', `/customers${query ? `?${query}` : ''}`);
  },
  createCustomer: (payload) =>
    USE_MOCK ? mockCreateCustomer(payload) : request('POST', '/customers', payload),
  updateCustomer: (id, payload) =>
    USE_MOCK ? mockUpdateCustomer(id, payload) : request('PATCH', `/customers/${id}`, payload),
  getCustomer: (id) =>
    USE_MOCK ? mockGetCustomer(id) : request('GET', `/customers/${id}`),
  recordCustomerPayment: (customerId, payload) =>
    USE_MOCK
      ? mockRecordCustomerPayment(customerId, payload)
      : request('POST', `/customers/${customerId}/payments`, payload),
  voidCustomerPayment: (paymentId) =>
    USE_MOCK
      ? mockVoidCustomerPayment(paymentId)
      : request('POST', `/customers/payments/${paymentId}/void`),
  getCreditReport: (params = {}) => {
    if (USE_MOCK) return mockGetCreditReport(params);
    const qs = new URLSearchParams();
    if (params.as_of) qs.set('as_of', params.as_of);
    const query = qs.toString();
    return request('GET', `/reports/credit${query ? `?${query}` : ''}`);
  },
  downloadCreditLedgerCsv: async (params = {}) => {
    if (USE_MOCK) {
      return 'entry_date,entry_type,reference_id,order_no,customer_id,customer_name,amount,method,note\n';
    }
    const qs = new URLSearchParams({ type: 'credit_ledger' });
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    if (params.customer_id) qs.set('customer_id', String(params.customer_id));
    const token = authToken || localStorage.getItem(TOKEN_STORAGE_KEY);
    const res = await fetch(`/api/reports/export?${qs.toString()}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      throw new Error('Failed to export credit ledger CSV');
    }
    return res.text();
  },
  getSettings: () =>
    USE_MOCK ? wait({ ...mockSettings }) : request('GET', '/settings'),
  updateSettings: (payload) =>
    USE_MOCK ? mockUpdateSettings(payload) : request('PUT', '/settings', payload),
  getUsers: () =>
    USE_MOCK ? wait(mockUsers.map((u) => ({ ...u }))) : request('GET', '/users'),
  createUser: (payload) =>
    USE_MOCK ? mockCreateUser(payload) : request('POST', '/users', payload),
  updateUser: (id, payload) =>
    USE_MOCK ? mockUpdateUser(id, payload) : request('PUT', `/users/${id}`, payload),
  resetUserPassword: (id, new_password) =>
    USE_MOCK
      ? mockResetUserPassword(id, new_password)
      : request('POST', `/users/${id}/reset-password`, { new_password }),
  deleteUser: (id) =>
    USE_MOCK ? mockDeleteUser(id) : request('DELETE', `/users/${id}`),
  changePassword: async (old_password, new_password) => {
    if (USE_MOCK) return mockChangePassword(old_password, new_password);
    const data = await request('POST', '/auth/change-password', { old_password, new_password });
    if (data?.token) {
      setAuthSession(data.token, authUser);
    }
    return data;
  },
  testPrinter: (printer) =>
    USE_MOCK
      ? new Promise((resolve) =>
        setTimeout(
          () =>
            resolve({
              ok: true,
              printer,
              message: `Test slip printed to ${printer} printer (${printer === 'cashier'
                ? mockSettings.cashier_printer
                : mockSettings.kitchen_printer_ip
                })`,
            }),
          300
        )
      )
      : request('POST', '/printers/test', { printer }),
};
