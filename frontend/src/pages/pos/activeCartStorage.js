// Active cart persistence so a 401 session expiry / reload within 12 hours
// restores the cashier's in-progress order for the same user.

const STORAGE_PREFIX = 'pos:active-cart';
export const ACTIVE_CART_MAX_AGE_MS = 12 * 60 * 60 * 1000;

const VALID_ORDER_TYPES = ['dine_in', 'takeaway', 'delivery'];
const VALID_PAYMENT_METHODS = ['cash', 'card', 'online', 'credit'];

export function getActiveCartStorageKey(user) {
  const id = user?.id != null && String(user.id).trim() !== '' ? String(user.id).trim() : '';
  return id ? `${STORAGE_PREFIX}:${id}` : `${STORAGE_PREFIX}:guest`;
}

function defaultStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function toText(value, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function normalizeSavedLine(raw) {
  if (!isPlainObject(raw)) return null;
  const qty = Number(raw.qty);
  if (!Number.isInteger(qty) || qty <= 0) return null;
  const notes = toText(raw.notes);

  if (raw.type === 'deal') {
    const dealId = Number(raw.deal_id);
    if (!Number.isInteger(dealId) || dealId <= 0) return null;
    return { type: 'deal', deal_id: dealId, qty, notes };
  }

  const variantId = Number(raw.variant_id);
  if (!Number.isInteger(variantId) || variantId <= 0) return null;
  return { type: 'variant', variant_id: variantId, qty, notes };
}

export function loadActiveCart(user, storage = defaultStorage(), now = Date.now()) {
  const key = getActiveCartStorageKey(user);
  try {
    const rawText = storage?.getItem(key);
    if (typeof rawText !== 'string' || rawText === '') return null;
    const parsed = JSON.parse(rawText);
    if (!isPlainObject(parsed)) return null;

    const savedAt = Number(parsed.savedAt);
    if (!Number.isFinite(savedAt) || now - savedAt > ACTIVE_CART_MAX_AGE_MS || savedAt > now + 60000) {
      storage?.removeItem(key);
      return null;
    }

    const items = Array.isArray(parsed.items)
      ? parsed.items.map(normalizeSavedLine).filter(Boolean)
      : [];
    if (items.length === 0) return null;

    const orderType = VALID_ORDER_TYPES.includes(parsed.orderType) ? parsed.orderType : 'dine_in';
    const paymentMethod = VALID_PAYMENT_METHODS.includes(parsed.paymentMethod)
      ? parsed.paymentMethod
      : 'cash';
    const customerIdNum = Number(parsed.customerId);
    const customerId =
      paymentMethod === 'credit' && Number.isInteger(customerIdNum) && customerIdNum > 0
        ? customerIdNum
        : null;
    const paidNow = paymentMethod === 'credit' ? toText(parsed.paidNow) : '';
    const paidNowMethod =
      paymentMethod === 'credit' && ['cash', 'card', 'online'].includes(parsed.paidNowMethod)
        ? parsed.paidNowMethod
        : '';

    return {
      savedAt,
      items,
      orderType,
      tableNo: toText(parsed.tableNo),
      customerId,
      paidNow,
      paidNowMethod,
      customerName: toText(parsed.customerName),
      customerPhone: toText(parsed.customerPhone),
      deliveryAddress: toText(parsed.deliveryAddress),
      paymentMethod,
    };
  } catch {
    return null;
  }
}

export function saveActiveCart(user, state, storage = defaultStorage(), now = Date.now()) {
  const key = getActiveCartStorageKey(user);
  try {
    const items = Array.isArray(state?.items)
      ? state.items.map(normalizeSavedLine).filter(Boolean)
      : [];
    if (items.length === 0) {
      storage?.removeItem(key);
      return;
    }

    const payload = {
      savedAt: now,
      items,
      orderType: VALID_ORDER_TYPES.includes(state.orderType) ? state.orderType : 'dine_in',
      tableNo: toText(state.tableNo),
      customerId:
        state.paymentMethod === 'credit' && Number.isInteger(Number(state.customerId)) && Number(state.customerId) > 0
          ? Number(state.customerId)
          : null,
      paidNow: state.paymentMethod === 'credit' ? toText(state.paidNow) : '',
      paidNowMethod:
        state.paymentMethod === 'credit' && ['cash', 'card', 'online'].includes(state.paidNowMethod)
          ? state.paidNowMethod
          : '',
      customerName: toText(state.customerName),
      customerPhone: toText(state.customerPhone),
      deliveryAddress: toText(state.deliveryAddress),
      paymentMethod: VALID_PAYMENT_METHODS.includes(state.paymentMethod)
        ? state.paymentMethod
        : 'cash',
    };
    storage?.setItem(key, JSON.stringify(payload));
  } catch {
    // Private mode / quota exceeded: cart stays in memory.
  }
}

export function clearActiveCart(user, storage = defaultStorage()) {
  try {
    storage?.removeItem(getActiveCartStorageKey(user));
  } catch {
    // Ignore storage errors
  }
}

export function reconcileActiveCartWithMenu(savedCart, menu) {
  if (!savedCart || !Array.isArray(savedCart.items) || !menu) {
    return { items: [], droppedCount: 0 };
  }

  const variantsById = new Map();
  for (const cat of menu.categories || []) {
    for (const item of cat.items || []) {
      if (item.is_archived === true || item.is_available === false) continue;
      for (const variant of item.variants || []) {
        if (variant.is_available === false) continue;
        if (variant.price === null || variant.price === undefined) continue;
        const price = Number(variant.price);
        if (!Number.isFinite(price)) continue;
        variantsById.set(Number(variant.id), {
          key: `variant:${variant.id}`,
          type: 'variant',
          variant_id: variant.id,
          deal_id: null,
          name_en: item.name_en,
          name_ur: item.name_ur ?? null,
          variant_name: variant.variant_name,
          unit_price: price,
        });
      }
    }
  }

  const dealsById = new Map();
  for (const deal of menu.deals || []) {
    if (deal.is_archived === true || deal.is_available === false) continue;
    if (deal.price === null || deal.price === undefined) continue;
    const price = Number(deal.price);
    if (!Number.isFinite(price)) continue;
    dealsById.set(Number(deal.id), {
      key: `deal:${deal.id}`,
      type: 'deal',
      variant_id: null,
      deal_id: deal.id,
      name_en: deal.name,
      name_ur: deal.name_ur ?? null,
      variant_name: null,
      unit_price: price,
    });
  }

  const items = [];
  let droppedCount = 0;

  for (const line of savedCart.items) {
    const match =
      line.type === 'deal'
        ? dealsById.get(Number(line.deal_id))
        : variantsById.get(Number(line.variant_id));

    if (!match) {
      droppedCount += 1;
      continue;
    }

    items.push({
      ...match,
      qty: line.qty,
      notes: line.notes || '',
    });
  }

  return {
    items,
    droppedCount,
    orderType: savedCart.orderType,
    tableNo: savedCart.tableNo,
    customerName: savedCart.customerName,
    customerPhone: savedCart.customerPhone,
    deliveryAddress: savedCart.deliveryAddress,
    paymentMethod: savedCart.paymentMethod,
  };
}
