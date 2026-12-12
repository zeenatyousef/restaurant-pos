import { roundMoney, toNumber } from './helpers.js';

/**
 * Z-report refund policy flag (pending final client confirmation: "cancel par cash wapas hota hai?"):
 * When true, cancelled orders whose payment_status remained 'paid' (PR #20) count as refunds
 * in the shift when they were cancelled (cash refunds reduce cash drawer; card refunds stay separate).
 * Flip to false if cancelled-paid orders should NOT reduce the drawer unless explicitly 'refunded'.
 */
export const COUNT_CANCELLED_PAID_AS_REFUND = true;

function isPaidOrRefunded(paymentStatus) {
  return paymentStatus === 'paid' || paymentStatus === 'refunded';
}

function shouldCountAsRefund(order, countCancelledPaidAsRefund) {
  if (order.payment_status === 'refunded') return true;
  if (countCancelledPaidAsRefund && order.status === 'cancelled' && order.payment_status === 'paid') {
    return true;
  }
  return false;
}

/**
 * Pure Z-report summary calculation for a shift:
 * - salesTotal: non-cancelled orders created in this shift (excludes cancelled orders; no double-deduction).
 * - cashSalesGross: ALL cash-paid orders created in this shift, including ones later cancelled
 *   (so cashRefunds can be subtracted without double-deducting cancelled orders).
 * - cashRefunds: paid/refunded cash orders cancelled during THIS shift (cross-shift safe).
 * - cardRefunds: paid/refunded card orders cancelled during THIS shift (tracked for card machine, NOT subtracted from drawer).
 * - onlineRefunds: paid/refunded online orders cancelled during THIS shift (tracked separately, NOT subtracted from drawer).
 * - expectedCash: openingCash + cashSalesGross + creditRecoveriesCash - cashRefunds.
 */
export function calculateShiftZReport({
  shiftOrders = [],
  cancelledOrdersInShift = [],
  shiftPayments = [],
  voidedCrossShiftCreditPayments = [],
  openingCash = 0,
  countCancelledPaidAsRefund = COUNT_CANCELLED_PAID_AS_REFUND,
}) {
  let salesTotal = 0;
  let cashSalesGross = 0;
  let cashSalesNet = 0;
  let cardSales = 0;
  let onlineSales = 0;
  let creditSales = 0;
  let discountsTotal = 0;
  let ordersCount = 0;
  let cancelledCount = 0;

  for (const o of shiftOrders) {
    const total = toNumber(o.total) || 0;
    const discount = toNumber(o.discount) || 0;
    const paidCash = o.payment_method === 'cash' && isPaidOrRefunded(o.payment_status);

    if (o.status === 'cancelled') {
      cancelledCount += 1;
      if (paidCash) {
        // Cash entered the drawer when originally paid in this shift; refund is deducted via cashRefunds
        // in the shift where cancellation occurred.
        cashSalesGross += total;
      }
      // Cancelled orders are excluded from salesTotal and discountsTotal.
      continue;
    }

    ordersCount += 1;
    salesTotal += total;
    discountsTotal += discount;

    if (o.payment_method === 'credit') {
      creditSales += total;
    } else if (o.payment_status === 'paid') {
      if (o.payment_method === 'cash') {
        cashSalesGross += total;
        cashSalesNet += total;
      } else if (o.payment_method === 'card') {
        cardSales += total;
      } else if (o.payment_method === 'online') {
        onlineSales += total;
      }
    }
  }

  let cashRefunds = 0;
  let cardRefunds = 0;
  let onlineRefunds = 0;

  for (const o of cancelledOrdersInShift) {
    if (!shouldCountAsRefund(o, countCancelledPaidAsRefund)) continue;
    const total = toNumber(o.total) || 0;
    if (o.payment_method === 'cash') {
      cashRefunds += total;
    } else if (o.payment_method === 'card') {
      cardRefunds += total;
    } else if (o.payment_method === 'online') {
      onlineRefunds += total;
    }
  }

  for (const vp of voidedCrossShiftCreditPayments) {
    const amt = toNumber(vp.amount) || 0;
    if (amt <= 0) continue;
    if (vp.method === 'cash') {
      cashRefunds += amt;
    } else if (vp.method === 'card') {
      cardRefunds += amt;
    } else if (vp.method === 'online') {
      onlineRefunds += amt;
    }
  }

  let creditRecoveriesCash = 0;
  let creditRecoveriesCard = 0;
  let creditRecoveriesOnline = 0;

  for (const p of shiftPayments) {
    if (p.voided_at) continue;
    const amount = toNumber(p.amount) || 0;
    if (p.method === 'cash') {
      creditRecoveriesCash += amount;
    } else if (p.method === 'card') {
      creditRecoveriesCard += amount;
    } else if (p.method === 'online') {
      creditRecoveriesOnline += amount;
    }
  }

  const roundedOpeningCash = roundMoney(toNumber(openingCash) || 0);
  const roundedCashSalesGross = roundMoney(cashSalesGross);
  const roundedCashRefunds = roundMoney(cashRefunds);
  const roundedCardRefunds = roundMoney(cardRefunds);
  const roundedOnlineRefunds = roundMoney(onlineRefunds);
  const roundedCreditRecoveriesCash = roundMoney(creditRecoveriesCash);
  const roundedCreditRecoveriesCard = roundMoney(creditRecoveriesCard);
  const roundedCreditRecoveriesOnline = roundMoney(creditRecoveriesOnline);
  const expectedCash = roundMoney(
    roundedOpeningCash + roundedCashSalesGross + roundedCreditRecoveriesCash - roundedCashRefunds
  );

  return {
    salesTotal: roundMoney(salesTotal),
    cashSalesGross: roundedCashSalesGross,
    cashSalesNet: roundMoney(cashSalesNet),
    cashSales: roundedCashSalesGross,
    cardSales: roundMoney(cardSales),
    onlineSales: roundMoney(onlineSales),
    creditSales: roundMoney(creditSales),
    creditRecoveriesCash: roundedCreditRecoveriesCash,
    creditRecoveriesCard: roundedCreditRecoveriesCard,
    creditRecoveriesOnline: roundedCreditRecoveriesOnline,
    creditRecoveriesTotal: roundMoney(
      roundedCreditRecoveriesCash + roundedCreditRecoveriesCard + roundedCreditRecoveriesOnline
    ),
    cashRefunds: roundedCashRefunds,
    cardRefunds: roundedCardRefunds,
    onlineRefunds: roundedOnlineRefunds,
    refundsTotal: roundedCashRefunds,
    discountsTotal: roundMoney(discountsTotal),
    ordersCount,
    cancelledCount,
    openingCash: roundedOpeningCash,
    expectedCash,
    refundPolicyApplied: countCancelledPaidAsRefund,
  };
}
