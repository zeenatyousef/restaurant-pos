import { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChefHat,
  Clock,
  Loader2,
  Printer,
  RotateCcw,
} from 'lucide-react';
import { getPrintButtonLabel, getPrintStatusMeta } from '../printStatusHelpers.js';

// The POS screen colours come from index.css (--pos-*). The fallbacks keep this
// popup readable if it is ever rendered outside the /pos layout.
const POS_FONT =
  "'Inter', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

function normalizeFailedSlips(failed) {
  const list = Array.isArray(failed) ? failed : [];
  const slips = [];
  for (const entry of list) {
    // The cashier printer is the customer receipt
    const slip = entry === 'cashier' ? 'receipt' : entry;
    if ((slip === 'receipt' || slip === 'kitchen') && !slips.includes(slip)) {
      slips.push(slip);
    }
  }
  return slips;
}

function describeFailedSlips(slips) {
  if (slips.length >= 2) return 'Receipt and kitchen slip failed to print';
  return slips[0] === 'kitchen'
    ? 'Kitchen slip failed to print'
    : 'Receipt failed to print';
}

export default function SuccessModal({
  status = 'success',
  orderNumber,
  failed = [],
  reprinting = false,
  onReprint,
  printStatus = { receipt: 'not_printed', kitchen: 'not_printed' },
  printJobs = [],
  orderSummary = null,
  printingTargets = {},
  onPrintTarget,
  onRetryJob,
  onClose,
}) {
  const isManual = status === 'manual';
  const isPrintFailed = status === 'print_failed';
  const isPrinting = status === 'printing';
  const failedSlips = normalizeFailedSlips(failed);
  const closeRef = useRef(onClose);
  const primaryButtonRef = useRef(null);

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  // Auto-print success closes itself after 3 seconds. Manual mode and failed slips wait for cashier.
  useEffect(() => {
    if (isPrintFailed || isManual) return undefined;
    const timer = setTimeout(() => closeRef.current?.(), 3000);
    return () => clearTimeout(timer);
  }, [isManual, isPrintFailed, orderNumber]);

  useEffect(() => {
    primaryButtonRef.current?.focus();
  }, [status]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeRef.current?.();
        return;
      }
      if (e.key === 'Enter' && !isManual) {
        e.preventDefault();
        if (isPrintFailed) {
          if (!reprinting) onReprint?.();
        } else {
          closeRef.current?.();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isManual, isPrintFailed, onReprint, reprinting]);

  const findFailedJob = (target) => {
    const printer = target === 'receipt' ? 'cashier' : 'kitchen';
    return (printJobs || []).find((j) => j.printer === printer && j.status === 'failed') || null;
  };

  if (isManual) {
    const receiptStatus = printStatus?.receipt || 'not_printed';
    const kitchenStatus = printStatus?.kitchen || 'not_printed';
    const receiptMeta = getPrintStatusMeta(receiptStatus);
    const kitchenMeta = getPrintStatusMeta(kitchenStatus);
    const failedReceiptJob = receiptStatus === 'failed' ? findFailedJob('receipt') : null;
    const failedKitchenJob = kitchenStatus === 'failed' ? findFailedJob('kitchen') : null;

    return (
      <div
        className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="order-success-title"
        onClick={() => closeRef.current?.()}
        style={{ '--pos-font': POS_FONT }}
      >
        <div
          className="w-full max-w-md rounded-2xl border shadow-2xl p-6 text-center"
          style={{
            fontFamily: 'var(--pos-font)',
            background: 'var(--pos-card, #FFFFFF)',
            borderColor: 'var(--pos-border, #E2E8F0)',
            color: 'var(--pos-text, #0F172A)',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div
            aria-hidden="true"
            className="mx-auto mb-3 w-14 h-14 rounded-2xl flex items-center justify-center bg-emerald-100 dark:bg-emerald-950/60"
          >
            <CheckCircle2 className="w-7 h-7" style={{ color: 'var(--pos-success, #16A34A)' }} />
          </div>

          <h2 id="order-success-title" className="text-lg sm:text-xl font-bold break-words">
            Order #{orderNumber} placed
          </h2>
          <p className="mt-1 text-xs font-medium" style={{ color: 'var(--pos-muted, #64748B)' }}>
            Print slips manually below, or start the next order.
          </p>

          {orderSummary?.payment_method === 'credit' && (
            <div className="mt-3 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-left text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-[var(--pos-muted)]">Total</span>
                <span className="font-bold">Rs {Number(orderSummary.total || 0).toLocaleString('en-PK')}</span>
              </div>
              {Number(orderSummary.credit_paid_now || 0) > 0 && (
                <div className="flex justify-between text-[#16A34A] dark:text-emerald-400 font-bold">
                  <span>Paid now</span>
                  <span>Rs {Number(orderSummary.credit_paid_now).toLocaleString('en-PK')}</span>
                </div>
              )}
              <div className="flex justify-between font-bold">
                <span>Balance due (this order)</span>
                <span>
                  Rs{' '}
                  {Number(
                    orderSummary.credit_balance_due ??
                      Number(orderSummary.total || 0) - Number(orderSummary.credit_paid_now || 0)
                  ).toLocaleString('en-PK')}
                </span>
              </div>
              {orderSummary.customer_balance_after !== null &&
                orderSummary.customer_balance_after !== undefined && (
                  <div className="flex justify-between pt-1 border-t border-amber-200 dark:border-amber-800 font-extrabold text-[#EA580C]">
                    <span>Customer Udhar balance after this order</span>
                    <span>Rs {Number(orderSummary.customer_balance_after).toLocaleString('en-PK')}</span>
                  </div>
                )}
            </div>
          )}

          <div className="mt-4 space-y-3 text-left">
            {/* Receipt print row */}
            <div className="rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--pos-muted)]">
                  Customer Receipt
                </span>
                <span
                  data-testid="manual-receipt-status"
                  className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${receiptMeta.chipClass}`}
                >
                  {receiptMeta.label}
                </span>
              </div>
              <button
                ref={primaryButtonRef}
                type="button"
                disabled={Boolean(printingTargets.receipt)}
                onClick={() => onPrintTarget?.('receipt')}
                className="w-full min-h-[46px] px-4 rounded-xl bg-[#0F172A] dark:bg-[#EA580C] hover:opacity-95 disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition duration-150"
              >
                <Printer className="w-4 h-4 shrink-0" />
                <span>{getPrintButtonLabel('receipt', receiptStatus, Boolean(printingTargets.receipt))}</span>
              </button>
              {receiptStatus === 'failed' && (
                <div className="flex items-center justify-between gap-2 text-xs text-[#DC2626] pt-1">
                  <span className="truncate">{failedReceiptJob?.last_error || 'Receipt print failed'}</span>
                  <button
                    type="button"
                    onClick={() =>
                      failedReceiptJob ? onRetryJob?.(failedReceiptJob.id) : onPrintTarget?.('receipt')
                    }
                    className="shrink-0 px-2.5 py-1 rounded-lg bg-[#DC2626] text-white font-bold cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              )}
            </div>

            {/* Kitchen print row */}
            <div className="rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--pos-muted)]">
                  Kitchen Ticket
                </span>
                <span
                  data-testid="manual-kitchen-status"
                  className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${kitchenMeta.chipClass}`}
                >
                  {kitchenMeta.label}
                </span>
              </div>
              <button
                type="button"
                disabled={Boolean(printingTargets.kitchen)}
                onClick={() => onPrintTarget?.('kitchen')}
                className="w-full min-h-[46px] px-4 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition duration-150"
              >
                <ChefHat className="w-4 h-4 shrink-0" />
                <span>{getPrintButtonLabel('kitchen', kitchenStatus, Boolean(printingTargets.kitchen))}</span>
              </button>
              {kitchenStatus === 'failed' && (
                <div className="flex items-center justify-between gap-2 text-xs text-[#DC2626] pt-1">
                  <span className="truncate">{failedKitchenJob?.last_error || 'Kitchen print failed'}</span>
                  <button
                    type="button"
                    onClick={() =>
                      failedKitchenJob ? onRetryJob?.(failedKitchenJob.id) : onPrintTarget?.('kitchen')
                    }
                    className="shrink-0 px-2.5 py-1 rounded-lg bg-[#DC2626] text-white font-bold cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              )}
            </div>

            {kitchenStatus === 'not_printed' && (
              <p
                role="status"
                className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300"
              >
                Kitchen ko order nahi gaya — Kitchen Ticket print karein.
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => closeRef.current?.()}
            className="mt-4 w-full min-h-[44px] px-4 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] text-sm font-semibold cursor-pointer"
          >
            Done / Next Order
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-success-title"
      onClick={() => {
        if (!reprinting) closeRef.current?.();
      }}
      style={{ '--pos-font': POS_FONT }}
    >
      <div
        className="w-full max-w-sm rounded-2xl border shadow-2xl p-6 text-center"
        style={{
          fontFamily: 'var(--pos-font)',
          background: 'var(--pos-card, #FFFFFF)',
          borderColor: 'var(--pos-border, #E2E8F0)',
          color: 'var(--pos-text, #0F172A)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          aria-hidden="true"
          className={`mx-auto mb-4 w-16 h-16 rounded-2xl flex items-center justify-center ${
            isPrintFailed
              ? 'bg-amber-100 dark:bg-amber-950/60'
              : isPrinting
              ? 'bg-[var(--pos-surface)]'
              : 'bg-emerald-100 dark:bg-emerald-950/60'
          }`}
        >
          {isPrintFailed ? (
            <AlertTriangle
              className="w-8 h-8"
              style={{ color: 'var(--pos-warning, #D97706)' }}
            />
          ) : isPrinting ? (
            <Clock
              className="w-8 h-8"
              style={{ color: 'var(--pos-muted, #64748B)' }}
            />
          ) : (
            <CheckCircle2
              className="w-8 h-8"
              style={{ color: 'var(--pos-success, #16A34A)' }}
            />
          )}
        </div>

        <h2
          id="order-success-title"
          className="text-lg sm:text-xl font-bold break-words"
          style={{ color: 'var(--pos-text, #0F172A)' }}
        >
          Order #{orderNumber} {isPrintFailed ? 'saved' : 'placed'}
        </h2>

        <p
          className="mt-2 text-sm font-medium"
          style={{ color: 'var(--pos-muted, #64748B)' }}
        >
          {isPrintFailed
            ? `${describeFailedSlips(failedSlips)}. The order is saved — reprint the slip now or later.`
            : isPrinting
            ? 'The order is saved. Slips are still printing — watch the print status bar or check Failed Prints.'
            : 'Receipt and kitchen slip printed'}
        </p>

        <div className="mt-5 space-y-2">
          {isPrintFailed ? (
            <>
              <button
                ref={primaryButtonRef}
                type="button"
                disabled={reprinting}
                onClick={() => onReprint?.()}
                className="w-full min-h-[48px] px-4 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition duration-150 active:scale-[0.98]"
              >
                {reprinting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RotateCcw className="w-4 h-4" />
                )}
                <span>{reprinting ? 'Reprinting...' : 'Reprint failed slip'}</span>
              </button>
              <button
                type="button"
                disabled={reprinting}
                onClick={() => closeRef.current?.()}
                className="w-full min-h-[44px] px-4 rounded-xl border text-sm font-semibold cursor-pointer transition duration-150"
                style={{
                  borderColor: 'var(--pos-border, #E2E8F0)',
                  background: 'var(--pos-surface, #F8FAFC)',
                  color: 'var(--pos-text, #0F172A)',
                }}
              >
                Continue without printing
              </button>
            </>
          ) : (
            <button
              ref={primaryButtonRef}
              type="button"
              onClick={() => closeRef.current?.()}
              className="w-full min-h-[48px] px-4 rounded-xl bg-[#0F172A] dark:bg-[#EA580C] text-white text-sm font-bold cursor-pointer transition duration-150 active:scale-[0.98]"
            >
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
