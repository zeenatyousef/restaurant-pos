function roundMoney(value) {
  const num = Number(value) || 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

/**
 * Mirrors backend/src/routes/orders.js totals calculation for cart preview.
 */
export function computeOrderPreviewTotals({
  subtotal = 0,
  discount = 0,
  orderType = 'dine_in',
  taxPercent = 0,
  serviceChargePercent = 0,
  deliveryChargeRate = 0,
} = {}) {
  const cleanSubtotal = roundMoney(Math.max(0, Number(subtotal) || 0));
  const cleanDiscount = roundMoney(Math.max(0, Number(discount) || 0));
  const cleanTaxPercent = Math.max(0, Number(taxPercent) || 0);
  const cleanServicePercent = Math.max(0, Number(serviceChargePercent) || 0);
  const cleanDeliveryRate = Math.max(0, Number(deliveryChargeRate) || 0);

  const taxable = roundMoney(Math.max(0, cleanSubtotal - cleanDiscount));
  const taxAmount = roundMoney((taxable * cleanTaxPercent) / 100);
  const serviceCharge =
    orderType === 'dine_in' ? roundMoney((taxable * cleanServicePercent) / 100) : 0;
  const deliveryCharge = orderType === 'delivery' ? roundMoney(cleanDeliveryRate) : 0;
  const total = roundMoney(taxable + taxAmount + serviceCharge + deliveryCharge);

  return {
    subtotal: cleanSubtotal,
    taxPercent: cleanTaxPercent,
    taxAmount,
    serviceChargePercent: cleanServicePercent,
    serviceCharge,
    deliveryCharge,
    total,
  };
}

export function validatePaidNow(rawAmount, paidNowMethod, orderTotal) {
  const trimmed = String(rawAmount ?? '').trim();
  if (!trimmed) {
    return { valid: true, hasAdvance: false, amount: 0, error: '' };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) {
    return { valid: false, hasAdvance: true, amount: 0, error: 'Advance amount must be greater than 0.' };
  }
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return { valid: false, hasAdvance: true, amount: 0, error: 'Advance amount can have at most 2 decimal places.' };
  }
  if (num >= Number(orderTotal || 0)) {
    return {
      valid: false,
      hasAdvance: true,
      amount: num,
      error: 'Poora paisa de raha hai to Cash/Card/Online order chunein.',
    };
  }
  if (!['cash', 'card', 'online'].includes(paidNowMethod)) {
    return {
      valid: false,
      hasAdvance: true,
      amount: num,
      error: 'Please select Cash, Card, or Online for the advance payment.',
    };
  }
  return { valid: true, hasAdvance: true, amount: roundMoney(num), error: '' };
}
