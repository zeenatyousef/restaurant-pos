import { useEffect } from 'react';
import {
  ArrowLeft,
  Banknote,
  Bike,
  CheckCircle2,
  Clock,
  CreditCard,
  ShoppingBag,
  Smartphone,
  StickyNote,
  UtensilsCrossed,
  X,
} from 'lucide-react';

function formatPrice(amount) {
  return `Rs ${Number(amount || 0).toLocaleString('en-PK')}`;
}

function getOrderTypeInfo(type) {
  if (type === 'dine_in') return { label: 'Dine-in', Icon: UtensilsCrossed };
  if (type === 'takeaway') return { label: 'Takeaway', Icon: ShoppingBag };
  return { label: 'Delivery', Icon: Bike };
}

export default function OrderConfirmModal({
  open,
  items,
  orderType,
  tableNo,
  customerName,
  customerPhone,
  deliveryAddress,
  paymentMethod,
  paidNow = 0,
  paidNowMethod = '',
  subtotal,
  taxPercent = 0,
  taxAmount = 0,
  serviceChargePercent = 0,
  serviceCharge = 0,
  deliveryCharge = 0,
  total,
  cashReceived,
  submitting,
  onBack,
  onConfirm,
}) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !submitting) onBack();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, submitting, onBack]);

  if (!open) return null;

  const { label: typeLabel, Icon: TypeIcon } = getOrderTypeInfo(orderType);
  const parsedCash = Number(cashReceived);
  const showCashSummary =
    paymentMethod === 'cash' &&
    cashReceived !== '' &&
    Number.isFinite(parsedCash) &&
    parsedCash >= total;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-0 sm:p-4 animate-pos-fade"
      onClick={() => !submitting && onBack()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-order-title"
    >
      <div
        className="w-full sm:max-w-lg max-h-[90vh] flex flex-col bg-[var(--pos-card)] rounded-t-2xl sm:rounded-2xl shadow-2xl border border-[var(--pos-border)] overflow-hidden animate-pos-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[var(--pos-border)] bg-[var(--pos-surface)] flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 id="confirm-order-title" className="text-lg font-bold text-[var(--pos-text)]">
              Review &amp; Confirm Order
            </h2>
            <p className="text-xs text-[var(--pos-muted)] mt-0.5">
              Verify order details before sending to kitchen &amp; cashier
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onBack}
            className="w-11 h-11 flex items-center justify-center rounded-xl bg-[var(--pos-card)] border border-[var(--pos-border)] text-[var(--pos-text)] cursor-pointer"
            aria-label="Close review"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-[var(--pos-bg)]">
          {/* Order summary meta */}
          <div className="rounded-2xl border border-[var(--pos-border)] bg-[var(--pos-card)] p-3.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-full bg-[#0F172A] dark:bg-[#EA580C] text-white">
                <TypeIcon className="w-3.5 h-3.5" />
                <span>{typeLabel}</span>
              </span>
              {orderType === 'dine_in' && tableNo && (
                <span className="text-xs font-bold px-3 py-1 rounded-full bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                  Table {tableNo}
                </span>
              )}
            </div>

            <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-full bg-[var(--pos-surface)] text-[var(--pos-text)] border border-[var(--pos-border)] capitalize">
              {paymentMethod === 'cash' ? (
                <Banknote className="w-3.5 h-3.5 text-[#16A34A]" />
              ) : paymentMethod === 'online' ? (
                <Smartphone className="w-3.5 h-3.5 text-blue-600" />
              ) : paymentMethod === 'credit' ? (
                <Clock className="w-3.5 h-3.5 text-amber-600" />
              ) : (
                <CreditCard className="w-3.5 h-3.5 text-[#EA580C]" />
              )}
              <span>
                {paymentMethod === 'credit'
                  ? `UDHAR${customerName ? ` – ${customerName}` : ''}`
                  : paymentMethod}
              </span>
            </span>

            {orderType === 'delivery' && (
              <div className="w-full pt-2 mt-1 border-t border-[var(--pos-border)] text-xs space-y-0.5 text-[var(--pos-muted)]">
                <p className="text-[var(--pos-text)] font-semibold">
                  Phone: {customerPhone}
                </p>
                <p>Address: {deliveryAddress}</p>
              </div>
            )}
          </div>

          {/* Items list */}
          <div className="rounded-2xl border border-[var(--pos-border)] bg-[var(--pos-card)] divide-y divide-[var(--pos-border)]">
            {items.map((line) => (
              <div key={line.key} className="p-3.5 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm font-semibold text-[var(--pos-text)]">
                      {line.qty}× {line.name_en}
                    </span>
                    {line.variant_name && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-orange-100 dark:bg-orange-950/60 text-[#EA580C] dark:text-orange-400">
                        {line.variant_name}
                      </span>
                    )}
                    {line.type === 'deal' && (
                      <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-amber-300 text-slate-950">
                        DEAL
                      </span>
                    )}
                  </div>
                  {line.notes && (
                    <p className="text-xs text-amber-900 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded-lg mt-1 inline-flex items-center gap-1">
                      <StickyNote className="w-3 h-3" />
                      <span>{line.notes}</span>
                    </p>
                  )}
                </div>
                <span className="text-sm font-extrabold text-[var(--pos-text)] shrink-0">
                  {formatPrice(line.unit_price * line.qty)}
                </span>
              </div>
            ))}
          </div>

          {/* Totals */}
          <div className="rounded-2xl border border-[var(--pos-border)] bg-[var(--pos-card)] p-4 space-y-1.5 text-sm">
            <div className="flex justify-between text-[var(--pos-muted)]">
              <span>Subtotal</span>
              <span className="font-semibold text-[var(--pos-text)]">
                {formatPrice(subtotal)}
              </span>
            </div>
            {taxAmount > 0 && (
              <div className="flex justify-between text-[var(--pos-muted)]">
                <span>Tax ({taxPercent}%)</span>
                <span className="font-semibold text-[var(--pos-text)]">
                  {formatPrice(taxAmount)}
                </span>
              </div>
            )}
            {serviceCharge > 0 && (
              <div className="flex justify-between text-[var(--pos-muted)]">
                <span>Service Charge ({serviceChargePercent}%)</span>
                <span className="font-semibold text-[var(--pos-text)]">
                  {formatPrice(serviceCharge)}
                </span>
              </div>
            )}
            {orderType === 'delivery' && deliveryCharge > 0 && (
              <div className="flex justify-between text-[var(--pos-muted)]">
                <span>Delivery Charge</span>
                <span className="font-semibold text-[var(--pos-text)]">
                  {formatPrice(deliveryCharge)}
                </span>
              </div>
            )}
            <div className="flex justify-between items-baseline text-lg font-extrabold text-[var(--pos-text)] pt-2 border-t border-[var(--pos-border)]">
              <span>Total (Preview)</span>
              <span className="text-2xl text-[#EA580C]">{formatPrice(total)}</span>
            </div>
            {paymentMethod === 'credit' && Number(paidNow) > 0 && (
              <div className="pt-1.5 border-t border-[var(--pos-border)] space-y-1 text-xs">
                <div className="flex justify-between text-[#16A34A] dark:text-emerald-400 font-bold">
                  <span>Paid now ({String(paidNowMethod || '').toUpperCase()})</span>
                  <span>{formatPrice(paidNow)}</span>
                </div>
                <div className="flex justify-between font-bold text-[var(--pos-text)]">
                  <span>Baqi udhar (is order ka)</span>
                  <span>{formatPrice(Math.max(0, Number(total) - Number(paidNow)))}</span>
                </div>
              </div>
            )}
            {showCashSummary && (
              <div className="flex justify-between text-xs font-bold text-[#16A34A] dark:text-emerald-400 pt-1">
                <span>Cash Received: {formatPrice(parsedCash)}</span>
                <span>Change: {formatPrice(parsedCash - total)}</span>
              </div>
            )}
          </div>
        </div>

        <div className="px-4 sm:px-5 py-3.5 border-t border-[var(--pos-border)] bg-[var(--pos-card)] flex items-center gap-3 shrink-0">
          <button
            type="button"
            disabled={submitting}
            onClick={onBack}
            className="h-12 px-5 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] hover:border-[#EA580C] text-[var(--pos-text)] text-sm font-bold flex items-center gap-1.5 cursor-pointer transition duration-150 active:scale-[0.98]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>

          <button
            type="button"
            disabled={submitting}
            onClick={onConfirm}
            className="flex-1 h-12 px-5 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] disabled:opacity-60 text-white text-base font-bold flex items-center justify-center gap-2 shadow-md shadow-orange-600/20 cursor-pointer transition duration-150 active:scale-[0.98]"
          >
            <CheckCircle2 className="w-5 h-5" />
            <span>{submitting ? 'Placing Order...' : 'Confirm & Place Order'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
