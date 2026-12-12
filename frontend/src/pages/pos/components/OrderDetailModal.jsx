import { useEffect, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  ChefHat,
  CreditCard,
  Printer,
  Repeat,
  Smartphone,
  StickyNote,
  X,
} from 'lucide-react';
import { api } from '../../../api';
import {
  getOrderPrintStatus,
  getPrintButtonLabel,
  getPrintStatusMeta,
} from '../printStatusHelpers.js';

function formatPrice(amount) {
  return `Rs ${Number(amount || 0).toLocaleString('en-PK')}`;
}

function formatTime(createdAt, orderDate) {
  if (!createdAt) return orderDate || 'Today';
  const d = new Date(createdAt);
  if (Number.isNaN(d.getTime())) return orderDate || 'Today';
  return d.toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit' });
}

function getStatusBadge(status) {
  if (status === 'completed') {
    return {
      label: 'Completed',
      className:
        'bg-emerald-100 text-[#16A34A] border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    };
  }
  if (status === 'cancelled') {
    return {
      label: 'Cancelled',
      className:
        'bg-red-100 text-[#DC2626] border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
    };
  }
  return {
    label: 'Pending',
    className:
      'bg-amber-100 text-[#D97706] border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  };
}

function getPrintBadge(status) {
  if (status === 'printed') {
    return 'bg-emerald-100 text-[#16A34A] border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800';
  }
  if (status === 'failed') {
    return 'bg-red-100 text-[#DC2626] border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800';
  }
  return 'bg-amber-100 text-[#D97706] border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800';
}

function formatOrderType(type) {
  if (type === 'dine_in') return 'Dine-in';
  if (type === 'takeaway') return 'Takeaway';
  if (type === 'delivery') return 'Delivery';
  return type || '';
}

export default function OrderDetailModal({
  orderId,
  onClose,
  onOrderUpdated,
  onReprint,
  onRepeatOrder,
  reprintingKey,
}) {
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState('cash');
  const [refundWarning, setRefundWarning] = useState('');
  const [advanceRefundNotice, setAdvanceRefundNotice] = useState('');

  useEffect(() => {
    if (!orderId) return;
    let active = true;
    setLoading(true);
    setError('');
    setAdvanceRefundNotice('');
    setConfirmCancel(false);
    setRefundWarning('');

    api
      .getOrder(orderId)
      .then((data) => {
        if (!active) return;
        setOrder(data);
        setSelectedPaymentMethod(data.payment_method || 'cash');
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || 'Failed to load order details');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [orderId]);

  useEffect(() => {
    if (!orderId) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [orderId, onClose]);

  if (!orderId) return null;

  const handleStatusChange = async (nextStatus) => {
    if (!order) return;
    try {
      setActionLoading(true);
      setError('');
      const updated = await api.updateOrderStatus(order.id, nextStatus);
      setOrder(updated);
      setConfirmCancel(false);
      setRefundWarning(updated?.refund_warning || '');
      if (Number(updated?.credit_advance_refunded || 0) > 0) {
        setAdvanceRefundNotice(
          `Advance ${formatPrice(updated.credit_advance_refunded)} wapas dena hai (customer ko).`
        );
      }
      onOrderUpdated(updated);
    } catch (err) {
      setError(err.message || 'Failed to update order status');
    } finally {
      setActionLoading(false);
    }
  };

  const handlePaymentSave = async (method, status) => {
    if (!order) return;
    try {
      setActionLoading(true);
      setError('');
      const updated = await api.updateOrderPayment(order.id, {
        payment_method: method,
        payment_status: status,
      });
      setOrder(updated);
      setSelectedPaymentMethod(updated.payment_method || method);
      onOrderUpdated(updated);
    } catch (err) {
      if (err?.status === 403) {
        setError(err.message || 'Not allowed: only an admin can change payment on a paid order.');
      } else if (err?.status === 400) {
        setError(err.message || 'Invalid payment update.');
      } else {
        setError(err.message || 'Failed to update payment');
      }
    } finally {
      setActionLoading(false);
    }
  };

  const handleReprintClick = async (printer) => {
    if (!order) return;
    await onReprint(order.id, order.order_no, printer);
    api
      .getOrder(order.id)
      .then(setOrder)
      .catch(() => {});
  };

  const statusBadge = order ? getStatusBadge(order.status) : null;
  const isCancelled = order?.status === 'cancelled';
  const isCompleted = order?.status === 'completed';
  const isPending = order && !isCancelled && !isCompleted;
  const isPaid = order?.payment_status === 'paid';
  const cashReceived =
    order?.amount_received === null || order?.amount_received === undefined
      ? null
      : Number(order.amount_received);
  const cashChange =
    cashReceived === null ? 0 : cashReceived - Number(order?.total || 0);
  // Backend returns 403 "Only admin can cancel an order" for cashiers
  const isAdmin = api.getAuthUser()?.role === 'admin';

  const printingReceipt =
    order && (reprintingKey === `${order.id}:receipt` || reprintingKey === `${order.id}:cashier`);
  const printingKitchen = order && reprintingKey === `${order.id}:kitchen`;
  const printStatus = getOrderPrintStatus(order);
  const receiptMeta = getPrintStatusMeta(printStatus.receipt);
  const kitchenMeta = getPrintStatusMeta(printStatus.kitchen);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-0 sm:p-4 animate-pos-fade"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-detail-title"
    >
      <div
        className="w-full sm:max-w-lg max-h-[90vh] flex flex-col bg-[var(--pos-card)] rounded-t-2xl sm:rounded-2xl shadow-2xl border border-[var(--pos-border)] overflow-hidden animate-pos-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-[var(--pos-border)] bg-[var(--pos-surface)] flex items-center justify-between gap-3 shrink-0">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 id="order-detail-title" className="text-lg font-bold text-[var(--pos-text)]">
                {order ? `Order #${order.order_no} (Serial #${order.serial_no ?? order.id})` : 'Order Details'}
              </h2>
              {statusBadge && (
                <span
                  className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${statusBadge.className}`}
                >
                  {statusBadge.label}
                </span>
              )}
            </div>
            {order && (
              <p className="text-xs text-[var(--pos-muted)] mt-0.5">
                {formatOrderType(order.order_type)}
                {order.table_no ? ` · Table ${order.table_no}` : ''}
                {' · '}
                {formatTime(order.created_at, order.order_date)}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 flex items-center justify-center rounded-xl bg-[var(--pos-card)] border border-[var(--pos-border)] hover:border-[#EA580C] text-[var(--pos-text)] cursor-pointer transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
            aria-label="Close order details"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-[var(--pos-bg)]">
          {loading ? (
            <div className="space-y-3 animate-pulse py-4">
              <div className="h-24 rounded-2xl bg-[var(--pos-card)] border border-[var(--pos-border)]" />
              <div className="h-20 rounded-2xl bg-[var(--pos-card)] border border-[var(--pos-border)]" />
            </div>
          ) : error && !order ? (
            <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-sm text-[#DC2626] dark:text-red-300">
              {error}
            </div>
          ) : (
            order && (
              <>
                {error && (
                  <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs font-semibold text-[#DC2626] dark:text-red-300">
                    {error}
                  </div>
                )}

                {refundWarning && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs font-semibold text-amber-800 dark:text-amber-300">
                    {refundWarning}
                  </div>
                )}

                {advanceRefundNotice && (
                  <div
                    role="alert"
                    className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border-2 border-amber-400 dark:border-amber-700 text-xs sm:text-sm font-bold text-amber-900 dark:text-amber-200"
                  >
                    {advanceRefundNotice}
                  </div>
                )}

                {/* Delivery info */}
                {order.order_type === 'delivery' && (
                  <div className="rounded-2xl border border-[var(--pos-border)] bg-[var(--pos-card)] p-3.5 text-xs sm:text-sm space-y-1 shadow-xs">
                    <p className="font-bold text-[var(--pos-muted)] uppercase text-[11px] tracking-wider">
                      Delivery Details
                    </p>
                    {order.customer_name && (
                      <p className="text-[var(--pos-text)] font-semibold">
                        {order.customer_name}
                      </p>
                    )}
                    {order.customer_phone && (
                      <p className="text-[var(--pos-text)]">Phone: {order.customer_phone}</p>
                    )}
                    {order.delivery_address && (
                      <p className="text-[var(--pos-muted)]">
                        Address: {order.delivery_address}
                      </p>
                    )}
                  </div>
                )}

                {/* Items */}
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--pos-muted)]">
                    Items ({order.items?.length || 0})
                  </h3>
                  <div className="divide-y divide-[var(--pos-border)] rounded-2xl border border-[var(--pos-border)] bg-[var(--pos-card)] shadow-xs">
                    {(order.items || []).map((item, idx) => (
                      <div key={idx} className="p-3.5 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-semibold text-[var(--pos-text)]">
                              {item.qty}× {item.item_name}
                            </span>
                            {item.variant_name && (
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-orange-100 dark:bg-orange-950/60 text-[#EA580C] dark:text-orange-400">
                                {item.variant_name}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[var(--pos-muted)] mt-0.5">
                            {formatPrice(item.unit_price)} each
                          </p>
                          {item.notes && (
                            <p className="text-xs font-medium text-amber-900 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 px-2 py-0.5 rounded-lg mt-1 inline-flex items-center gap-1">
                              <StickyNote className="w-3 h-3 shrink-0" />
                              <span>{item.notes}</span>
                            </p>
                          )}
                        </div>
                        <span className="text-sm font-extrabold text-[var(--pos-text)] shrink-0">
                          {formatPrice(item.line_total ?? item.unit_price * item.qty)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Totals */}
                <div className="rounded-2xl border border-[var(--pos-border)] bg-[var(--pos-card)] p-4 space-y-1.5 text-sm shadow-xs">
                  <div className="flex justify-between text-[var(--pos-muted)]">
                    <span>Subtotal</span>
                    <span className="font-semibold text-[var(--pos-text)]">
                      {formatPrice(order.subtotal)}
                    </span>
                  </div>
                  {Number(order.discount) > 0 && (
                    <div className="flex justify-between text-[#16A34A] dark:text-emerald-400">
                      <span>Discount</span>
                      <span className="font-semibold">
                        − {formatPrice(order.discount)}
                      </span>
                    </div>
                  )}
                  {Number(order.tax_amount) > 0 && (
                    <div className="flex justify-between text-[var(--pos-muted)]">
                      <span>Tax ({order.tax_percent}%)</span>
                      <span className="font-semibold text-[var(--pos-text)]">
                        {formatPrice(order.tax_amount)}
                      </span>
                    </div>
                  )}
                  {Number(order.service_charge) > 0 && (
                    <div className="flex justify-between text-[var(--pos-muted)]">
                      <span>Service Charge</span>
                      <span className="font-semibold text-[var(--pos-text)]">
                        {formatPrice(order.service_charge)}
                      </span>
                    </div>
                  )}
                  {Number(order.delivery_charge) > 0 && (
                    <div className="flex justify-between text-[var(--pos-muted)]">
                      <span>Delivery Charge</span>
                      <span className="font-semibold text-[var(--pos-text)]">
                        {formatPrice(order.delivery_charge)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between items-baseline text-lg font-extrabold text-[var(--pos-text)] pt-2 border-t border-[var(--pos-border)]">
                    <span>Total</span>
                    <span className={isCancelled ? 'line-through text-[var(--pos-muted)]' : 'text-[#EA580C]'}>
                      {formatPrice(order.total)}
                    </span>
                  </div>
                  {cashReceived !== null && (
                    <div className="flex justify-between text-[var(--pos-muted)] pt-1.5 border-t border-[var(--pos-border)]">
                      <span>Cash Received</span>
                      <span className="font-semibold text-[var(--pos-text)]">
                        {formatPrice(cashReceived)}
                      </span>
                    </div>
                  )}
                  {cashReceived !== null && cashChange > 0 && (
                    <div className="flex justify-between text-[#16A34A] dark:text-emerald-400">
                      <span>Change</span>
                      <span className="font-semibold">{formatPrice(cashChange)}</span>
                    </div>
                  )}
                </div>

                {/* Reprint Slips */}
                {/* Print & Reprint */}
                {!isCancelled && (
                  <div className="rounded-2xl border border-[var(--pos-border)] bg-[var(--pos-card)] p-4 space-y-2.5 shadow-xs">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-bold uppercase tracking-wider text-[var(--pos-muted)]">
                        Print &amp; Reprint
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${receiptMeta.chipClass}`}
                        >
                          Receipt: {receiptMeta.label}
                        </span>
                        <span
                          className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${kitchenMeta.chipClass}`}
                        >
                          Kitchen: {kitchenMeta.label}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={printingReceipt}
                        onClick={() => handleReprintClick('receipt')}
                        className="h-11 px-3 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] hover:border-[#EA580C] disabled:opacity-60 text-xs sm:text-sm font-semibold text-[var(--pos-text)] flex items-center justify-center gap-2 cursor-pointer transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
                      >
                        <Printer className="w-4 h-4 shrink-0" />
                        <span>
                          {getPrintButtonLabel('receipt', printStatus.receipt, printingReceipt)}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={printingKitchen}
                        onClick={() => handleReprintClick('kitchen')}
                        className="h-11 px-3 rounded-xl border border-orange-200 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/40 hover:bg-orange-100 dark:hover:bg-orange-950/60 disabled:opacity-60 text-xs sm:text-sm font-semibold text-[#EA580C] dark:text-orange-400 flex items-center justify-center gap-2 cursor-pointer transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
                      >
                        <ChefHat className="w-4 h-4 shrink-0" />
                        <span>
                          {getPrintButtonLabel('kitchen', printStatus.kitchen, printingKitchen)}
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Payment controls */}
                {!isCancelled && (
                  <div className="rounded-2xl border border-[var(--pos-border)] bg-[var(--pos-card)] p-4 space-y-2.5 shadow-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-[var(--pos-muted)]">
                        Payment
                      </span>
                      <span
                        className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                          isPaid
                            ? 'bg-emerald-100 text-[#16A34A] dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-orange-100 text-[#EA580C] dark:bg-orange-950/60 dark:text-orange-400'
                        }`}
                      >
                        {order.payment_status === 'refunded'
                          ? `Refunded (${(order.payment_method || 'cash').toUpperCase()})`
                          : order.payment_method === 'credit'
                          ? `UDHAR${order.customer_name ? ` – ${order.customer_name}` : ''}`
                          : isPaid
                          ? `Paid (${(order.payment_method || 'cash').toUpperCase()})`
                          : 'Unpaid'}
                      </span>
                    </div>

                    {order.payment_method === 'credit' && (
                      <div className="space-y-2">
                        <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-3 text-xs space-y-1">
                          <div className="flex justify-between">
                            <span className="text-[var(--pos-muted)]">Total</span>
                            <span className="font-bold">{formatPrice(order.total)}</span>
                          </div>
                          {Number(order.credit_paid_now || 0) > 0 && (
                            <div className="flex justify-between text-[#16A34A] dark:text-emerald-400 font-bold">
                              <span>Paid now</span>
                              <span>{formatPrice(order.credit_paid_now)}</span>
                            </div>
                          )}
                          <div className="flex justify-between font-bold">
                            <span>Balance due (this order)</span>
                            <span>
                              {formatPrice(
                                order.credit_balance_due ??
                                  Number(order.total || 0) - Number(order.credit_paid_now || 0)
                              )}
                            </span>
                          </div>
                          {order.customer_balance_after !== null &&
                            order.customer_balance_after !== undefined && (
                              <div className="flex justify-between pt-1 border-t border-amber-200 dark:border-amber-800 font-extrabold text-[#EA580C]">
                                <span>Customer Udhar balance after this order</span>
                                <span>{formatPrice(order.customer_balance_after)}</span>
                              </div>
                            )}
                        </div>
                        <p className="text-xs font-medium text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl px-3 py-2">
                          Udhar order — customer ki wapsi se settle hota hai
                        </p>
                      </div>
                    )}

                    {order.payment_method !== 'credit' && order.payment_status !== 'refunded' && (isAdmin || !isPaid) && (
                      <div className="flex items-center gap-2 flex-wrap">
                        {[
                          { value: 'cash', label: 'Cash', Icon: Banknote },
                          { value: 'card', label: 'Card', Icon: CreditCard },
                          { value: 'online', label: 'Online', Icon: Smartphone },
                        ].map(({ value, label, Icon }) => (
                          <button
                            key={value}
                            type="button"
                            disabled={actionLoading}
                            onClick={() => setSelectedPaymentMethod(value)}
                            className={`h-11 px-4 rounded-xl text-sm font-bold flex items-center gap-1.5 transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] cursor-pointer ${
                              selectedPaymentMethod === value
                                ? 'bg-[#0F172A] dark:bg-[#EA580C] text-white'
                                : 'bg-[var(--pos-surface)] border border-[var(--pos-border)] text-[var(--pos-text)]'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                            <span>{label}</span>
                          </button>
                        ))}

                        {isAdmin && isPaid && (
                          <button
                            type="button"
                            disabled={actionLoading}
                            onClick={() => handlePaymentSave(selectedPaymentMethod, 'unpaid')}
                            className="h-11 px-4 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] hover:border-[#EA580C] disabled:opacity-45 disabled:cursor-not-allowed text-[var(--pos-text)] text-sm font-bold cursor-pointer transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
                          >
                            Mark Unpaid
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={
                            actionLoading ||
                            (isPaid && order.payment_method === selectedPaymentMethod)
                          }
                          onClick={() => handlePaymentSave(selectedPaymentMethod, 'paid')}
                          className="ml-auto h-11 px-4 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm font-bold cursor-pointer transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
                        >
                          {isPaid ? 'Update Payment' : 'Mark Paid'}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Cancel confirmation bar */}
                {confirmCancel && isAdmin && (
                  <div className="rounded-2xl border-2 border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 p-4 space-y-2.5">
                    <p className="text-sm font-bold text-[#DC2626] dark:text-red-300">
                      Cancel Order #{order.order_no}?
                    </p>
                    <p className="text-xs text-red-700 dark:text-red-300/90">
                      Cancelled orders stay in the list but are excluded from today&apos;s sales total.
                    </p>
                    {printStatus.kitchen === 'not_printed' && (
                      <p className="text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-100/80 dark:bg-amber-950/50 rounded-lg px-2.5 py-1.5">
                        Kitchen ticket kabhi print nahi hui — kitchen cancel slip nahi banegi.
                      </p>
                    )}
                    {order.payment_method === 'credit' && Number(order.credit_paid_now || 0) > 0 && (
                      <p className="text-xs font-bold text-amber-900 dark:text-amber-200 bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 rounded-lg px-2.5 py-1.5">
                        Is order ka advance {formatPrice(order.credit_paid_now)} customer ko wapas dena hoga.
                      </p>
                    )}
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => handleStatusChange('cancelled')}
                        className="h-11 px-4 rounded-xl bg-[#DC2626] hover:bg-red-700 disabled:opacity-60 text-white text-sm font-bold cursor-pointer transition duration-150 active:scale-[0.98]"
                      >
                        Yes, Cancel Order
                      </button>
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => setConfirmCancel(false)}
                        className="h-11 px-4 rounded-xl bg-[var(--pos-card)] border border-[var(--pos-border)] text-[var(--pos-text)] text-sm font-semibold cursor-pointer transition duration-150 active:scale-[0.98]"
                      >
                        Keep Order
                      </button>
                    </div>
                  </div>
                )}
              </>
            )
          )}
        </div>

        {/* Footer action buttons */}
        {order && (
          <div className="px-4 sm:px-5 py-3.5 border-t border-[var(--pos-border)] bg-[var(--pos-card)] flex flex-wrap items-center justify-between gap-2 shrink-0">
            {onRepeatOrder && (
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => {
                  onRepeatOrder(order);
                  onClose();
                }}
                className="h-11 px-4 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] hover:border-[#EA580C] text-[var(--pos-text)] text-sm font-bold flex items-center gap-1.5 cursor-pointer transition duration-150 active:scale-[0.98]"
              >
                <Repeat className="w-4 h-4 text-[#EA580C]" />
                <span>Repeat Order</span>
              </button>
            )}

            {isAdmin && !isCancelled && !confirmCancel && (
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => setConfirmCancel(true)}
                className="h-11 px-4 rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-950/60 disabled:opacity-60 text-[#DC2626] dark:text-red-300 text-sm font-bold cursor-pointer transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626]"
              >
                Cancel Order
              </button>
            )}

            {!isCancelled && isPending && (
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => handleStatusChange('completed')}
                className="ml-auto h-11 px-5 rounded-xl bg-[#16A34A] hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-bold flex items-center gap-1.5 cursor-pointer transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16A34A]"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{actionLoading ? 'Updating...' : 'Complete Order'}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
