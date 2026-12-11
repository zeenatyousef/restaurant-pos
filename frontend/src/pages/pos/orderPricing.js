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
  const serviceCharge = roundMoney((taxable * cleanServicePercent) / 100);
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
