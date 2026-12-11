import { formatRs } from './format.js';

function num(value) {
  if (value === null || value === undefined || value === '') return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function hasVal(value) {
  return value !== null && value !== undefined;
}

const LIVE_SUMMARY_KEYS = [
  'salesTotal',
  'cashSalesGross',
  'cardSales',
  'onlineSales',
  'creditSales',
  'creditRecoveriesCash',
  'creditRecoveriesCard',
  'creditRecoveriesOnline',
  'cashRefunds',
  'cardRefunds',
  'onlineRefunds',
  'expectedCash',
];

export function normalizeZReport(data) {
  if (!data) return null;
  const s = data.summary && typeof data.summary === 'object' ? data.summary : {};

  // Open-shift previews merge raw DB rows (snake_case DEFAULT 0) with live camelCase summary;
  // prefer camelCase / nested summary when live summary is present, and snake_case for closed DB rows.
  const preferLiveCamel =
    data.status === 'open' || LIVE_SUMMARY_KEYS.some((key) => data[key] !== undefined);

  const pick = (camelKey, snakeKey, summaryKey = camelKey) => {
    if (preferLiveCamel) {
      return data[camelKey] ?? s[summaryKey] ?? data[snakeKey];
    }
    return data[camelKey] ?? data[snakeKey] ?? s[summaryKey];
  };

  const openingCash = num(pick('openingCash', 'opening_cash'));
  const cashSalesGross = num(
    preferLiveCamel
      ? data.cashSalesGross ?? s.cashSalesGross ?? data.cash_sales_gross ?? data.cashSales ?? data.cash_sales
      : data.cash_sales_gross ?? data.cashSalesGross ?? s.cashSalesGross ?? data.cash_sales ?? data.cashSales
  );
  const cashRefunds = num(
    preferLiveCamel
      ? data.cashRefunds ?? s.cashRefunds ?? data.cash_refunds ?? data.refundsTotal ?? data.refunds_total
      : data.cash_refunds ?? data.cashRefunds ?? s.cashRefunds ?? data.refunds_total ?? data.refundsTotal
  );
  const cardRefunds = num(pick('cardRefunds', 'card_refunds'));
  const onlineRefunds = num(pick('onlineRefunds', 'online_refunds'));
  const cardSales = num(pick('cardSales', 'card_sales'));
  const onlineSales = num(pick('onlineSales', 'online_sales'));
  const creditSales = num(pick('creditSales', 'credit_sales'));
  const creditRecoveriesCash = num(pick('creditRecoveriesCash', 'credit_recoveries_cash'));
  const creditRecoveriesCard = num(pick('creditRecoveriesCard', 'credit_recoveries_card'));
  const creditRecoveriesOnline = num(pick('creditRecoveriesOnline', 'credit_recoveries_online'));
  const creditRecoveriesTotal = num(pick('creditRecoveriesTotal', 'credit_recoveries_total'));
  const salesTotal = num(pick('salesTotal', 'sales_total'));
  const discountsTotal = num(pick('discountsTotal', 'discounts_total'));
  const ordersCount = num(pick('ordersCount', 'orders_count'));
  const cancelledCount = num(pick('cancelledCount', 'cancelled_count'));
  const expectedCash =
    hasVal(data.expectedCash) || hasVal(data.expected_cash) || hasVal(s.expectedCash)
      ? num(pick('expectedCash', 'expected_cash'))
      : Math.round((openingCash + cashSalesGross + creditRecoveriesCash - cashRefunds) * 100) / 100;

  const hasClosing =
    hasVal(data.closingCash) || hasVal(data.closing_cash) || hasVal(s.closingCash);
  const closingCash = hasClosing ? num(pick('closingCash', 'closing_cash')) : null;
  const variance =
    hasVal(data.variance) || hasVal(s.variance) ? num(data.variance ?? s.variance) : null;

  return {
    id: data.id,
    status: data.status,
    openedAt: data.opened_at ?? data.openedAt,
    closedAt: data.closed_at ?? data.closedAt,
    openingCash,
    closingCash,
    expectedCash,
    variance,
    salesTotal,
    cashSalesGross,
    cardSales,
    onlineSales,
    creditSales,
    creditRecoveriesCash,
    creditRecoveriesCard,
    creditRecoveriesOnline,
    creditRecoveriesTotal,
    cashRefunds,
    cardRefunds,
    onlineRefunds,
    discountsTotal,
    ordersCount,
    cancelledCount,
    notes: data.notes ?? '',
  };
}

export default function ZReportCard({ report, title = 'Z-Report Summary', compact = false }) {
  const z = normalizeZReport(report);
  if (!z) return null;

  return (
    <div
      data-testid="zreport-card"
      className={`rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] ${
        compact ? 'p-3 text-xs' : 'p-4 text-sm'
      } space-y-2`}
    >
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--pos-border)]">
        <span className="font-bold text-[var(--pos-text)]">{title}</span>
        <span className="text-xs text-[var(--pos-muted)]">
          {z.ordersCount} active · {z.cancelledCount} cancelled
        </span>
      </div>

      <div className="space-y-1.5">
        <div className="flex justify-between">
          <span className="text-[var(--pos-muted)]">Opening Cash</span>
          <span className="font-semibold" data-testid="zreport-opening-cash">
            {formatRs(z.openingCash)}
          </span>
        </div>

        <div className="flex justify-between">
          <span className="text-[var(--pos-muted)]">Sales Total (excl. cancelled)</span>
          <span className="font-semibold" data-testid="zreport-sales-total">
            {formatRs(z.salesTotal)}
          </span>
        </div>

        <div className="flex justify-between">
          <span className="text-[var(--pos-muted)]">Cash Sales (gross)</span>
          <span className="font-semibold" data-testid="zreport-cash-sales-gross">
            {formatRs(z.cashSalesGross)}
          </span>
        </div>

        <div className="flex justify-between">
          <span className="text-[var(--pos-muted)]">Card Sales</span>
          <span className="font-semibold" data-testid="zreport-card-sales">
            {formatRs(z.cardSales)}
          </span>
        </div>

        <div className="flex justify-between">
          <span className="text-[var(--pos-muted)]">Online Sales</span>
          <span className="font-semibold" data-testid="zreport-online-sales">
            {formatRs(z.onlineSales)}
          </span>
        </div>

        {(z.creditSales > 0 ||
          z.creditRecoveriesCash > 0 ||
          z.creditRecoveriesCard > 0 ||
          z.creditRecoveriesOnline > 0) && (
          <>
            <div className="flex justify-between">
              <span className="text-[var(--pos-muted)]">Udhar (Credit) Sales</span>
              <span className="font-semibold" data-testid="zreport-credit-sales">
                {formatRs(z.creditSales)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--pos-muted)]">Udhar Wapsi (Cash)</span>
              <span className="font-semibold" data-testid="zreport-credit-recoveries-cash">
                {formatRs(z.creditRecoveriesCash)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--pos-muted)]">Udhar Wapsi (Card)</span>
              <span className="font-semibold" data-testid="zreport-credit-recoveries-card">
                {formatRs(z.creditRecoveriesCard)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--pos-muted)]">Udhar Wapsi (Online)</span>
              <span className="font-semibold" data-testid="zreport-credit-recoveries-online">
                {formatRs(z.creditRecoveriesOnline)}
              </span>
            </div>
          </>
        )}

        <div className="flex justify-between">
          <span className="text-[var(--pos-muted)]">Cash Refunds (from drawer)</span>
          <span
            className={`font-semibold ${z.cashRefunds > 0 ? 'text-red-600 dark:text-red-400' : ''}`}
            data-testid="zreport-cash-refunds"
          >
            {z.cashRefunds > 0 ? `-${formatRs(z.cashRefunds)}` : formatRs(0)}
          </span>
        </div>

        <div className="flex justify-between gap-2">
          <span className="text-[var(--pos-muted)]">
            Card Refunds{' '}
            <span className="text-[11px] opacity-80">(card machine, not drawer)</span>
          </span>
          <span
            className={`font-semibold shrink-0 ${
              z.cardRefunds > 0 ? 'text-amber-600 dark:text-amber-400' : ''
            }`}
            data-testid="zreport-card-refunds"
          >
            {formatRs(z.cardRefunds)}
          </span>
        </div>

        <div className="flex justify-between gap-2">
          <span className="text-[var(--pos-muted)]">
            Online Refunds{' '}
            <span className="text-[11px] opacity-80">(online transfer, not drawer)</span>
          </span>
          <span
            className={`font-semibold shrink-0 ${
              z.onlineRefunds > 0 ? 'text-blue-600 dark:text-blue-400' : ''
            }`}
            data-testid="zreport-online-refunds"
          >
            {formatRs(z.onlineRefunds)}
          </span>
        </div>

        <div className="flex justify-between pt-1.5 border-t border-[var(--pos-border)] font-bold">
          <span>Expected Cash Drawer</span>
          <span className="text-[#EA580C]" data-testid="zreport-expected-cash">
            {formatRs(z.expectedCash)}
          </span>
        </div>

        {z.closingCash !== null && (
          <>
            <div className="flex justify-between">
              <span className="text-[var(--pos-muted)]">Closing Cash (counted)</span>
              <span className="font-semibold" data-testid="zreport-closing-cash">
                {formatRs(z.closingCash)}
              </span>
            </div>
            {z.variance !== null && (
              <div className="flex justify-between">
                <span className="text-[var(--pos-muted)]">Variance</span>
                <span className="font-semibold" data-testid="zreport-variance">
                  {formatRs(z.variance)}
                </span>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
