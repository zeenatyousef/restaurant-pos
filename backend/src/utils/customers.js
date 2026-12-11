import { roundMoney, toNumber } from './helpers.js';

export const MAX_CUSTOMER_NAME_LENGTH = 120;
export const MAX_CUSTOMER_PHONE_LENGTH = 20;
export const MIN_CUSTOMER_PHONE_LENGTH = 7;
export const MAX_CREDIT_AMOUNT = 10000000;
export const MAX_PAYMENT_NOTE_LENGTH = 200;

/**
 * Computes a customer's live balance:
 * SUM(non-cancelled credit order totals) - SUM(non-voided customer_payments).
 */
export async function getCustomerBalanceSummary(client, customerId) {
  const [{ rows: ordRows }, { rows: payRows }] = await Promise.all([
    client.query(
      `SELECT COALESCE(SUM(total), 0) AS credit_orders_total
       FROM orders
       WHERE customer_id = $1 AND payment_method = 'credit' AND status <> 'cancelled'`,
      [customerId]
    ),
    client.query(
      `SELECT COALESCE(SUM(amount), 0) AS payments_total
       FROM customer_payments
       WHERE customer_id = $1 AND voided_at IS NULL`,
      [customerId]
    ),
  ]);

  const creditOrdersTotal = roundMoney(toNumber(ordRows[0]?.credit_orders_total) || 0);
  const paymentsTotal = roundMoney(toNumber(payRows[0]?.payments_total) || 0);
  const balance = roundMoney(creditOrdersTotal - paymentsTotal);

  return {
    credit_orders_total: creditOrdersTotal,
    payments_total: paymentsTotal,
    balance,
  };
}
