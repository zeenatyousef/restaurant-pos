import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bike,
  CheckCircle2,
  ChefHat,
  ChevronRight,
  Clock,
  Printer,
  RefreshCw,
  Repeat,
  RotateCcw,
  ShoppingBag,
  UtensilsCrossed,
} from 'lucide-react';
import { api, getLocalDateString } from '../../../api';
import {
  getOrderPrintStatus,
  getPrintButtonLabel,
  getPrintStatusMeta,
} from '../printStatusHelpers.js';
import OrderDetailModal from './OrderDetailModal.jsx';

function formatPrice(amount) {
  return `Rs ${Number(amount || 0).toLocaleString('en-PK')}`;
}

function formatTime(createdAt) {
  if (!createdAt) return 'Today';
  const d = new Date(createdAt);
  if (Number.isNaN(d.getTime())) return 'Today';
  return d.toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit' });
}

function getElapsedInfo(createdAt, nowMs) {
  if (!createdAt) return null;
  const ts = Date.parse(createdAt);
  if (Number.isNaN(ts)) return null;
  const mins = Math.max(0, Math.floor((nowMs - ts) / 60000));
  return {
    mins,
    label: mins < 1 ? 'Just now' : `${mins}m ago`,
    isLate: mins >= 15,
  };
}

function formatOrderType(type) {
  if (type === 'dine_in') return 'Dine-in';
  if (type === 'takeaway') return 'Takeaway';
  if (type === 'delivery') return 'Delivery';
  return type || '';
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

const STATUS_FILTERS = [
  { value: '', label: 'All' },
  { value: 'placed', label: 'Pending' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

const TYPE_FILTERS = [
  { value: '', label: 'All Types', Icon: null },
  { value: 'dine_in', label: 'Dine-in', Icon: UtensilsCrossed },
  { value: 'takeaway', label: 'Takeaway', Icon: ShoppingBag },
  { value: 'delivery', label: 'Delivery', Icon: Bike },
];

const MOCK_FAIL_OPTIONS = [
  { value: 'none', label: 'Off' },
  { value: 'kitchen', label: 'Fail Kitchen' },
  { value: 'cashier', label: 'Fail Cashier' },
  { value: 'both', label: 'Fail Both' },
];

export default function OrdersScreen({
  failedJobs,
  onRetryPrintJob,
  retryingJobId,
  onReprint,
  onRepeatOrder,
  onShowToast,
  reprintingKey,
  onRefreshFailedJobs,
  onOrdersSummaryChange,
}) {
  const [orders, setOrders] = useState([]);
  const [todaySummary, setTodaySummary] = useState({ totalSales: 0, activeCount: 0 });
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [completingId, setCompletingId] = useState(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [mockFailMode, setMockFailMode] = useState(() => api.getMockPrintFailMode());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const today = getLocalDateString();

  const loadOrders = useCallback(async () => {
    try {
      setLoading(true);
      setError('');

      const [filteredOrders, allTodayOrders] = await Promise.all([
        api.getOrders({
          date: today,
          status: statusFilter,
          type: typeFilter,
        }),
        statusFilter || typeFilter
          ? api.getOrders({ date: today })
          : Promise.resolve(null),
      ]);

      setOrders(filteredOrders);

      const summarySource = allTodayOrders || filteredOrders;
      const nonCancelled = summarySource.filter((o) => o.status !== 'cancelled');
      const totalSales = nonCancelled.reduce(
        (sum, o) => sum + Number(o.total || 0),
        0
      );
      setTodaySummary({
        totalSales,
        activeCount: nonCancelled.length,
      });
    } catch (err) {
      setError(err.message || "Failed to load today's orders");
    } finally {
      setLoading(false);
    }
  }, [today, statusFilter, typeFilter]);

  useEffect(() => {
    loadOrders();
    onRefreshFailedJobs();
  }, [loadOrders, onRefreshFailedJobs]);

  const handleOrderUpdated = useCallback((updatedOrder) => {
    loadOrders();
    if (onOrdersSummaryChange) {
      onOrdersSummaryChange();
    }
    if (updatedOrder?.status === 'cancelled') {
      if (Number(updatedOrder.credit_advance_refunded || 0) > 0) {
        onShowToast(
          'info',
          `Advance ${formatPrice(updatedOrder.credit_advance_refunded)} wapas dena hai (customer ko).`
        );
      } else if (typeof updatedOrder.kitchen_cancel_slip_queued === 'boolean') {
        onShowToast(
          'success',
          updatedOrder.kitchen_cancel_slip_queued
            ? `Order #${updatedOrder.order_no} cancelled — kitchen cancel slip queued.`
            : `Order #${updatedOrder.order_no} cancelled (no kitchen cancel slip needed).`
        );
      }
    }
  }, [loadOrders, onOrdersSummaryChange, onShowToast]);

  const handleRefreshAll = () => {
    loadOrders();
    onRefreshFailedJobs();
  };

  const handleMockFailModeChange = (mode) => {
    api.setMockPrintFailMode(mode);
    setMockFailMode(mode);
  };

  const handleQuickComplete = async (order) => {
    try {
      setCompletingId(order.id);
      await api.updateOrderStatus(order.id, 'completed');
      handleOrderUpdated();
      if (onShowToast) {
        onShowToast('success', `Order #${order.order_no} marked completed`);
      }
    } catch (err) {
      if (onShowToast) {
        onShowToast('error', err.message || 'Failed to complete order');
      }
    } finally {
      setCompletingId(null);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[var(--pos-bg)]">
      {/* Top summary & filters */}
      <div className="bg-[var(--pos-card)] border-b border-[var(--pos-border)] px-4 sm:px-6 py-4 space-y-3 shrink-0">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--pos-muted)]">
              Today&apos;s Sales ({today})
            </p>
            <div className="flex items-baseline gap-2.5 mt-0.5 flex-wrap">
              <span className="text-2xl sm:text-3xl font-extrabold text-[#EA580C]">
                {formatPrice(todaySummary.totalSales)}
              </span>
              <span className="text-xs font-medium text-[var(--pos-muted)]">
                {todaySummary.activeCount} active{' '}
                {todaySummary.activeCount === 1 ? 'order' : 'orders'} · cancelled excluded
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleRefreshAll}
            disabled={loading}
            className="h-11 px-4 rounded-xl bg-[var(--pos-surface)] border border-[var(--pos-border)] hover:border-[#EA580C] disabled:opacity-50 text-sm font-semibold text-[var(--pos-text)] flex items-center gap-2 cursor-pointer transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </div>

        {/* Filters */}
        <div className="max-w-5xl mx-auto flex flex-wrap items-center gap-2.5 pt-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            {STATUS_FILTERS.map((opt) => {
              const active = statusFilter === opt.value;
              return (
                <button
                  key={opt.value || 'all-status'}
                  type="button"
                  onClick={() => setStatusFilter(opt.value)}
                  className={`h-11 px-4 rounded-xl text-xs sm:text-sm font-semibold transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] cursor-pointer ${
                    active
                      ? 'bg-[#0F172A] dark:bg-[#EA580C] text-white shadow-xs'
                      : 'bg-[var(--pos-surface)] border border-[var(--pos-border)] text-[var(--pos-text)] hover:border-[#EA580C]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="h-6 w-px bg-[var(--pos-border)] hidden sm:block" />

          <div className="flex items-center gap-1.5 flex-wrap">
            {TYPE_FILTERS.map(({ value, label, Icon }) => {
              const active = typeFilter === value;
              return (
                <button
                  key={value || 'all-type'}
                  type="button"
                  onClick={() => setTypeFilter(value)}
                  className={`h-11 px-3.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] cursor-pointer ${
                    active
                      ? 'bg-[#EA580C] text-white shadow-xs'
                      : 'bg-orange-50 dark:bg-orange-950/40 text-[#EA580C] dark:text-orange-400 border border-orange-200 dark:border-orange-800 hover:bg-orange-100 dark:hover:bg-orange-950/60'
                  }`}
                >
                  {Icon && <Icon className="w-3.5 h-3.5 shrink-0" />}
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-5">
        {/* Failed Prints section */}
        <section className="max-w-5xl mx-auto">
          <div
            className={`rounded-2xl border p-4 space-y-3 shadow-sm ${
              failedJobs.length > 0
                ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40'
                : 'border-[var(--pos-border)] bg-[var(--pos-card)]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {failedJobs.length > 0 ? (
                  <AlertTriangle className="w-5 h-5 text-[#DC2626] dark:text-red-400 shrink-0" />
                ) : (
                  <Printer className="w-5 h-5 text-[var(--pos-muted)] shrink-0" />
                )}
                <h2
                  className={`text-sm sm:text-base font-bold ${
                    failedJobs.length > 0
                      ? 'text-[#DC2626] dark:text-red-300'
                      : 'text-[var(--pos-text)]'
                  }`}
                >
                  Failed Prints ({failedJobs.length})
                </h2>
                {failedJobs.length === 0 && (
                  <span className="text-xs text-[var(--pos-muted)]">
                    All print jobs succeeded
                  </span>
                )}
              </div>

              {api.isMock && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-semibold text-[var(--pos-muted)]">
                    Test print failure:
                  </span>
                  {MOCK_FAIL_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleMockFailModeChange(opt.value)}
                      className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold cursor-pointer transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] ${
                        mockFailMode === opt.value
                          ? 'bg-[#DC2626] text-white shadow-xs'
                          : 'bg-[var(--pos-surface)] border border-[var(--pos-border)] text-[var(--pos-text)] hover:border-[#EA580C]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {failedJobs.length > 0 && (
              <div className="space-y-2">
                {failedJobs.map((job) => {
                  const isRetrying = retryingJobId === job.id;
                  return (
                    <div
                      key={job.id}
                      className="rounded-xl border border-red-200 dark:border-red-800 bg-[var(--pos-card)] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-[var(--pos-text)]">
                            Order #{job.order_no ?? job.order_id}
                          </span>
                          <span className="text-xs font-bold uppercase px-2.5 py-0.5 rounded-full bg-red-100 dark:bg-red-950/60 text-[#DC2626] dark:text-red-300">
                            {job.printer}
                          </span>
                          {job.is_reprint && (
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--pos-surface)] text-[var(--pos-muted)]">
                              Reprint
                            </span>
                          )}
                          {job.retries > 0 && (
                            <span className="text-[11px] text-[var(--pos-muted)]">
                              Retries: {job.retries}
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-medium text-[#DC2626] dark:text-red-400 break-words">
                          {job.last_error || 'Printer error'}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={isRetrying}
                        onClick={() => onRetryPrintJob(job.id)}
                        className="shrink-0 h-11 px-4 rounded-xl bg-[#DC2626] hover:bg-red-700 disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626]"
                      >
                        <RotateCcw className={`w-4 h-4 ${isRetrying ? 'animate-spin' : ''}`} />
                        <span>{isRetrying ? 'Retrying...' : 'Retry Print'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Orders list */}
        <section className="max-w-5xl mx-auto">
          {error ? (
            <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-[#DC2626] dark:text-red-300 flex items-center justify-between gap-3">
              <span className="text-sm font-medium">{error}</span>
              <button
                type="button"
                onClick={loadOrders}
                className="min-h-[44px] px-4 rounded-xl bg-[#DC2626] text-white text-sm font-semibold hover:bg-red-700 cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : loading && orders.length === 0 ? (
            <div className="space-y-3 animate-pulse">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-32 rounded-2xl bg-[var(--pos-card)] border border-[var(--pos-border)] p-4 flex flex-col justify-between"
                >
                  <div className="flex justify-between">
                    <div className="h-5 w-40 rounded bg-slate-200 dark:bg-slate-700" />
                    <div className="h-6 w-20 rounded bg-orange-100 dark:bg-orange-950/60" />
                  </div>
                  <div className="h-10 w-64 rounded-xl bg-slate-100 dark:bg-slate-800" />
                </div>
              ))}
            </div>
          ) : orders.length === 0 ? (
            <div className="py-12 text-center bg-[var(--pos-card)] rounded-2xl border border-[var(--pos-border)] shadow-sm">
              <p className="text-base font-bold text-[var(--pos-text)]">
                No orders found
              </p>
              <p className="text-xs text-[var(--pos-muted)] mt-1">
                {statusFilter || typeFilter
                  ? 'Try clearing the filters to see all orders.'
                  : 'Orders placed from the Menu screen will appear here.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {orders.map((order) => {
                const statusBadge = getStatusBadge(order.status);
                const isCancelled = order.status === 'cancelled';
                const isPending = order.status !== 'completed' && !isCancelled;
                const elapsed = isPending ? getElapsedInfo(order.created_at, nowMs) : null;
                const itemCount = order.items
                  ? order.items.reduce((sum, item) => sum + Number(item.qty || 0), 0)
                  : Number(order.item_count || 0);

                const printingReceipt =
                  reprintingKey === `${order.id}:receipt` || reprintingKey === `${order.id}:cashier`;
                const printingKitchen = reprintingKey === `${order.id}:kitchen`;
                const printStatus = getOrderPrintStatus(order);
                const receiptMeta = getPrintStatusMeta(printStatus.receipt);
                const kitchenMeta = getPrintStatusMeta(printStatus.kitchen);
                const kitchenNotPrinted =
                  printStatus.kitchen === 'not_printed' && !isCancelled && order.status !== 'completed';
                const isCompleting = completingId === order.id;
                const cashReceived =
                  order.amount_received === null || order.amount_received === undefined
                    ? null
                    : Number(order.amount_received);
                const cashChange =
                  cashReceived === null ? 0 : cashReceived - Number(order.total || 0);

                return (
                  <div
                    key={order.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedOrderId(order.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedOrderId(order.id);
                      }
                    }}
                    className={`w-full text-left rounded-2xl border p-4 transition duration-150 cursor-pointer space-y-3 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] ${
                      isCancelled
                        ? 'border-[var(--pos-border)] bg-[var(--pos-surface)] opacity-75 hover:opacity-100'
                        : 'border-[var(--pos-border)] bg-[var(--pos-card)] hover:border-[#EA580C] hover:shadow-md'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-base sm:text-lg font-extrabold text-[var(--pos-text)]">
                                                         Order #{order.order_no} (S#{order.serial_no ?? order.id})
                          </span>
                          <span
                            className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${statusBadge.className}`}
                          >
                            {statusBadge.label}
                          </span>
                          {elapsed && (
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                                elapsed.isLate
                                  ? 'bg-red-100 text-[#DC2626] border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800'
                                  : 'bg-amber-50 text-[#D97706] border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                              }`}
                            >
                              <Clock className="w-3 h-3" />
                              <span>{elapsed.label}</span>
                            </span>
                          )}
                          <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-[var(--pos-surface)] text-[var(--pos-text)]">
                            {formatOrderType(order.order_type)}
                          </span>
                          {order.table_no && (
                            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                              Table {order.table_no}
                            </span>
                          )}
                          <span
                            className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${receiptMeta.chipClass}`}
                          >
                            Receipt: {receiptMeta.label}
                          </span>
                          <span
                            className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${kitchenMeta.chipClass}`}
                          >
                            Kitchen: {kitchenMeta.label}
                          </span>
                          {kitchenNotPrinted && (
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full border bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700">
                              Kitchen not printed
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2.5 text-xs text-[var(--pos-muted)] flex-wrap">
                          <span>{formatTime(order.created_at)}</span>
                          <span>·</span>
                          <span>
                            {itemCount} {itemCount === 1 ? 'item' : 'items'}
                          </span>
                          <span>·</span>
                          <span className="capitalize font-medium text-[var(--pos-text)]">
                            {order.payment_method === 'credit'
                              ? `UDHAR${order.customer_name ? ` – ${order.customer_name}` : ''}${
                                  Number(order.credit_paid_now || 0) > 0
                                    ? ` (Paid now: ${formatPrice(order.credit_paid_now)} · Due: ${formatPrice(
                                        order.credit_balance_due ??
                                          Number(order.total || 0) - Number(order.credit_paid_now || 0)
                                      )})`
                                    : ''
                                }`
                              : order.payment_status === 'paid'
                              ? `${order.payment_method || 'cash'} · Paid`
                              : order.payment_status === 'refunded'
                              ? `${order.payment_method || 'cash'} · Refunded`
                              : order.payment_method
                              ? `${order.payment_method} · Unpaid`
                              : 'Unpaid'}
                          </span>
                          {cashReceived !== null && (
                            <>
                              <span>·</span>
                              <span className="font-medium text-[var(--pos-text)]">
                                Cash {formatPrice(cashReceived)}
                                {cashChange > 0 ? ` · Change ${formatPrice(cashChange)}` : ''}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-[var(--pos-border)]">
                        <span
                          className={`text-xl font-extrabold ${
                            isCancelled ? 'line-through text-[var(--pos-muted)]' : 'text-[#EA580C]'
                          }`}
                        >
                          {formatPrice(order.total)}
                        </span>
                        <ChevronRight className="w-4 h-4 text-[var(--pos-muted)]" />
                      </div>
                    </div>

                    {/* Print/Reprint & Repeat buttons on every order row */}
                    <div
                      className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 pt-2.5 border-t border-[var(--pos-border)]"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {!isCancelled && (
                        <>
                          <button
                            type="button"
                            disabled={printingReceipt}
                            onClick={() => onReprint(order.id, order.order_no, 'receipt')}
                            className="h-11 px-4 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] hover:border-[#EA580C] disabled:opacity-60 text-xs sm:text-sm font-semibold text-[var(--pos-text)] flex items-center justify-center gap-2 cursor-pointer transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
                          >
                            <Printer className="w-4 h-4 shrink-0" />
                            <span>
                              {getPrintButtonLabel('receipt', printStatus.receipt, printingReceipt)}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={printingKitchen}
                            onClick={() => onReprint(order.id, order.order_no, 'kitchen')}
                            className="h-11 px-4 rounded-xl border border-orange-200 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/40 hover:bg-orange-100 dark:hover:bg-orange-950/60 disabled:opacity-60 text-xs sm:text-sm font-semibold text-[#EA580C] dark:text-orange-400 flex items-center justify-center gap-2 cursor-pointer transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
                          >
                            <ChefHat className="w-4 h-4 shrink-0" />
                            <span>
                              {getPrintButtonLabel('kitchen', printStatus.kitchen, printingKitchen)}
                            </span>
                          </button>
                        </>
                      )}
                      {onRepeatOrder && (
                        <button
                          type="button"
                          onClick={() => onRepeatOrder(order)}
                          className="h-11 px-4 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-card)] hover:border-[#EA580C] text-xs sm:text-sm font-semibold text-[var(--pos-text)] flex items-center justify-center gap-2 cursor-pointer transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] sm:ml-auto"
                        >
                          <Repeat className="w-4 h-4 text-[#EA580C] shrink-0" />
                          <span>Repeat Order</span>
                        </button>
                      )}
                      {isPending && (
                        <button
                          type="button"
                          disabled={isCompleting}
                          onClick={() => handleQuickComplete(order)}
                          className="h-11 px-4 rounded-xl bg-[#16A34A] hover:bg-emerald-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16A34A]"
                        >
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>{isCompleting ? 'Completing...' : 'Complete'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <OrderDetailModal
        orderId={selectedOrderId}
        onClose={() => setSelectedOrderId(null)}
        onOrderUpdated={handleOrderUpdated}
        onReprint={onReprint}
        onRepeatOrder={onRepeatOrder}
        reprintingKey={reprintingKey}
      />
    </div>
  );
}
