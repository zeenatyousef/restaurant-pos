import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Eye, RotateCcw } from 'lucide-react';
import { api } from '../../api';
import {
  Badge,
  Button,
  Card,
  ErrorBanner,
  LoadingSkeleton,
  Modal,
  PageHeader,
  Select,
  Table,
  ZReportCard,
  downloadCsv,
  formatOrderType,
  formatPaymentMethod,
  formatRs,
  normalizeZReport,
  useToast,
} from '../../components';

function paymentMethodTone(method) {
  const m = String(method || '').trim().toLowerCase();
  if (m === 'cash') return 'success';
  if (m === 'online') return 'info';
  return 'neutral';
}

function statusBadgeTone(status) {
  if (status === 'completed') return 'success';
  if (status === 'cancelled') return 'danger';
  return 'warning';
}

function statusLabel(status) {
  if (status === 'completed') return 'Completed';
  if (status === 'cancelled') return 'Cancelled';
  return 'Pending';
}

export default function SalesHistoryPage() {
  const toast = useToast();
  const [orders, setOrders] = useState([]);
  const [cashiers, setCashiers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('');
  const [cashierFilter, setCashierFilter] = useState('');

  const [selectedOrder, setSelectedOrder] = useState(null);
  const [shiftPreview, setShiftPreview] = useState(null);
  const [shifts, setShifts] = useState([]);
  const [selectedShift, setSelectedShift] = useState(null);

  const loadShifts = useCallback(async () => {
    try {
      const [preview, shiftList] = await Promise.all([api.getShiftPreview(), api.getShifts()]);
      setShiftPreview(preview || null);
      setShifts(Array.isArray(shiftList) ? shiftList : []);
    } catch {
      // Non-fatal: orders table remains usable even if shift query fails
    }
  }, []);

  useEffect(() => {
    api
      .getUsers()
      .then((list) => setCashiers(Array.isArray(list) ? list : []))
      .catch(() => {});
    loadShifts();
  }, [loadShifts]);

  const loadOrders = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const list = await api.getOrders({
        from: fromDate || undefined,
        to: toDate || undefined,
        status: statusFilter || undefined,
        type: typeFilter || undefined,
        payment_method: paymentFilter || undefined,
        cashier_id: cashierFilter || undefined,
      });
      setOrders(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err.message || 'Failed to load sales history');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, statusFilter, typeFilter, paymentFilter, cashierFilter]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const summary = useMemo(() => {
    const active = orders.filter((o) => o.status !== 'cancelled');
    const cancelledCount = orders.length - active.length;
    const totalSales = active.reduce((s, o) => s + Number(o.total || 0), 0);
    return {
      totalCount: orders.length,
      activeCount: active.length,
      cancelledCount,
      totalSales,
    };
  }, [orders]);

  const resetFilters = () => {
    setFromDate('');
    setToDate('');
    setStatusFilter('');
    setTypeFilter('');
    setPaymentFilter('');
    setCashierFilter('');
  };

  const handleExportSalesCsv = () => {
    downloadCsv(
      `khan-dera-sales-history-${fromDate || 'all'}-to-${toDate || 'all'}.csv`,
      [
        'Serial #',
        'Order #',
        'Date',
        'Cashier',
        'Type',
        'Table',
        'Customer',
        'Phone',
        'Items Qty',
        'Payment Status',
        'Payment Method',
        'Status',
        'Total (PKR)',
      ],
      orders.map((o) => [
        o.serial_no ?? '',
        o.order_no,
        o.order_date,
        o.cashier_name || '',
        formatOrderType(o.order_type),
        o.table_no ?? '',
        o.customer_name || '',
        o.customer_phone || '',
        (o.items || []).reduce((s, it) => s + Number(it.qty || 0), 0),
        o.payment_status,
        o.payment_method ? formatPaymentMethod(o.payment_method) : '',
        o.status,
        o.total,
      ])
    );
    toast.success('Exported sales history CSV');
  };

  if (loading && orders.length === 0) {
    return (
      <div>
        <PageHeader
          title="Sales History"
          subtitle="Filter past orders and view itemized receipts"
        />
        <LoadingSkeleton rows={6} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales History"
        subtitle="Filter orders by date range, status, order type, and payment method"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={handleExportSalesCsv} disabled={orders.length === 0}>
              <Download className="w-4 h-4" />
              Export Sales CSV
            </Button>
            <Button variant="secondary" onClick={resetFilters}>
              <RotateCcw className="w-4 h-4" />
              Reset Filters
            </Button>
          </div>
        }
      />

      <ErrorBanner message={error} onRetry={loadOrders} />

      {/* Filters */}
      <Card bodyClassName="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div>
            <label
              htmlFor="sales-from"
              className="block text-xs font-semibold text-[var(--pos-muted)] mb-1"
            >
              From Date
            </label>
            <input
              id="sales-from"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] text-sm text-[var(--pos-text)]"
            />
          </div>
          <div>
            <label
              htmlFor="sales-to"
              className="block text-xs font-semibold text-[var(--pos-muted)] mb-1"
            >
              To Date
            </label>
            <input
              id="sales-to"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] text-sm text-[var(--pos-text)]"
            />
          </div>
          <Select
            id="sales-status"
            label="Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All Statuses</option>
            <option value="placed">Pending / Placed</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </Select>
          <Select
            id="sales-type"
            label="Order Type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
          >
            <option value="">All Types</option>
            <option value="dine_in">Dine-in</option>
            <option value="takeaway">Takeaway</option>
            <option value="delivery">Delivery</option>
          </Select>
          <Select
            id="sales-payment"
            label="Payment"
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
          >
            <option value="">All Payments</option>
            <option value="cash">Cash</option>
            <option value="card">Card</option>
            <option value="online">Online</option>
            <option value="credit">Udhar</option>
          </Select>
          <Select
            id="sales-cashier"
            label="Cashier"
            value={cashierFilter}
            onChange={(e) => setCashierFilter(e.target.value)}
          >
            <option value="">All Cashiers</option>
            {cashiers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.role})
              </option>
            ))}
          </Select>
        </div>
      </Card>

      {/* Filtered Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-[var(--pos-border)] bg-[var(--pos-card)] p-4 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-[var(--pos-muted)]">
            Filtered Total Sales
          </p>
          <p className="text-2xl font-extrabold text-[#EA580C] mt-1">
            {formatRs(summary.totalSales)}
          </p>
          <p className="text-xs text-[var(--pos-muted)] mt-0.5">
            Cancelled orders excluded
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--pos-border)] bg-[var(--pos-card)] p-4 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-[var(--pos-muted)]">
            Orders Count
          </p>
          <p className="text-2xl font-extrabold text-[var(--pos-text)] mt-1">
            {summary.activeCount} active
          </p>
          <p className="text-xs text-[var(--pos-muted)] mt-0.5">
            {summary.cancelledCount} cancelled · {summary.totalCount} total
          </p>
        </div>
      </div>

      {/* Shift Z-Reports */}
      {(shiftPreview?.summary || shifts.length > 0) && (
        <Card
          title="Shift Z-Reports"
          subtitle="Cash refunds deduct from drawer; card refunds are tracked separately for card machine reversal"
          bodyClassName="p-4 space-y-4"
        >
          {shiftPreview?.summary && (
            <ZReportCard
              title={`Current Open Shift #${shiftPreview.openShift?.id ?? ''}`}
              report={{ ...shiftPreview.openShift, ...shiftPreview.summary }}
            />
          )}

          {shifts.filter((s) => s.status === 'closed').length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--pos-muted)]">
                Closed Shifts
              </p>
              <div className="divide-y divide-[var(--pos-border)] rounded-xl border border-[var(--pos-border)]">
                {shifts
                  .filter((s) => s.status === 'closed')
                  .slice(0, 10)
                  .map((s) => {
                    const z = normalizeZReport(s);
                    return (
                      <div
                        key={s.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm"
                      >
                        <div>
                          <span className="font-bold">Shift #{s.id}</span>
                          <span className="text-xs text-[var(--pos-muted)] ml-2">
                            {s.closed_at ? new Date(s.closed_at).toLocaleString('en-PK') : '-'}
                          </span>
                          <p className="text-xs text-[var(--pos-muted)]">
                            Sales {formatRs(z.salesTotal)} · Cash Gross {formatRs(z.cashSalesGross)} ·
                            Online {formatRs(z.onlineSales)} · Cash Refunds {formatRs(z.cashRefunds)} ·
                            Card Refunds {formatRs(z.cardRefunds)} · Online Refunds{' '}
                            {formatRs(z.onlineRefunds)} · Expected {formatRs(z.expectedCash)}
                          </p>
                        </div>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setSelectedShift(s)}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          View Z-Report
                        </Button>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Orders Table */}
      <Table
        columns={[
          {
            key: 'serial_no',
            label: 'Serial',
            nowrap: true,
            render: (row) => (
              <span className="font-semibold text-[var(--pos-muted)]">
                {row.serial_no != null ? `#${row.serial_no}` : '-'}
              </span>
            ),
          },
          {
            key: 'order_no',
            label: 'Order #',
            nowrap: true,
            render: (row) => <span className="font-extrabold">#{row.order_no}</span>,
          },
          { key: 'order_date', label: 'Date', nowrap: true },
          {
            key: 'cashier_name',
            label: 'Cashier',
            nowrap: true,
            render: (row) => row.cashier_name || '-',
          },
          {
            key: 'order_type',
            label: 'Type / Customer',
            render: (row) => (
              <div>
                <p className="font-semibold">
                  {formatOrderType(row.order_type)}
                  {row.table_no ? ` · Table ${row.table_no}` : ''}
                </p>
                {(row.customer_name || row.customer_phone) && (
                  <p className="text-xs text-[var(--pos-muted)]">
                    {[row.customer_name, row.customer_phone]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
            ),
          },
          {
            key: 'items',
            label: 'Items',
            nowrap: true,
            render: (row) => {
              const count = (row.items || []).reduce(
                (s, it) => s + Number(it.qty || 0),
                0
              );
              return `${count} ${count === 1 ? 'item' : 'items'}`;
            },
          },
          {
            key: 'payment_status',
            label: 'Payment',
            nowrap: true,
            render: (row) => {
              if (row.payment_status === 'paid') {
                const method = row.payment_method || 'cash';
                return (
                  <div className="inline-flex items-center gap-1.5">
                    <Badge tone="success">Paid</Badge>
                    <Badge tone={paymentMethodTone(method)}>
                      {formatPaymentMethod(method)}
                    </Badge>
                  </div>
                );
              }
              if (row.payment_status === 'refunded') {
                return (
                  <div className="inline-flex items-center gap-1.5">
                    <Badge tone="danger">Refunded</Badge>
                    {row.payment_method && (
                      <Badge tone={paymentMethodTone(row.payment_method)}>
                        {formatPaymentMethod(row.payment_method)}
                      </Badge>
                    )}
                  </div>
                );
              }
              if (row.payment_method === 'credit') {
                return (
                  <div className="inline-flex items-center gap-1.5 flex-wrap">
                    <Badge tone="warning">Udhar</Badge>
                    {row.customer_name && (
                      <span className="text-xs font-semibold text-[var(--pos-text)]">
                        {row.customer_name}
                      </span>
                    )}
                  </div>
                );
              }
              return <Badge tone="warning">Pending</Badge>;
            },
          },
          {
            key: 'status',
            label: 'Status',
            nowrap: true,
            render: (row) => (
              <Badge tone={statusBadgeTone(row.status)}>
                {statusLabel(row.status)}
              </Badge>
            ),
          },
          {
            key: 'total',
            label: 'Total',
            align: 'right',
            nowrap: true,
            render: (row) => (
              <span className="font-extrabold text-[#EA580C]">
                {formatRs(row.total)}
              </span>
            ),
          },
          {
            key: 'actions',
            label: '',
            align: 'right',
            nowrap: true,
            render: (row) => (
              <Button
                variant="secondary"
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedOrder(row);
                }}
              >
                <Eye className="w-3.5 h-3.5" />
                Details
              </Button>
            ),
          },
        ]}
        data={orders}
        emptyTitle="No matching orders"
        emptyDescription="Adjust or reset the filters above to see more orders."
        onRowClick={(row) => setSelectedOrder(row)}
      />

      {/* Order Detail Modal */}
      <Modal
        open={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        title={
          selectedOrder
            ? selectedOrder.serial_no != null
              ? `Serial #${selectedOrder.serial_no} · Order #${selectedOrder.order_no}`
              : `Order #${selectedOrder.order_no}`
            : 'Order Detail'
        }
        subtitle={
          selectedOrder
            ? `${selectedOrder.order_date} · ${formatOrderType(
                selectedOrder.order_type
              )}${selectedOrder.table_no ? ` (Table ${selectedOrder.table_no})` : ''}`
            : ''
        }
        size="md"
        footer={
          <Button variant="secondary" onClick={() => setSelectedOrder(null)}>
            Close
          </Button>
        }
      >
        {selectedOrder && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={statusBadgeTone(selectedOrder.status)}>
                {statusLabel(selectedOrder.status)}
              </Badge>
              {selectedOrder.payment_status === 'paid' ? (
                <Badge tone={paymentMethodTone(selectedOrder.payment_method)}>
                  Paid via {formatPaymentMethod(selectedOrder.payment_method || 'cash')}
                </Badge>
              ) : selectedOrder.payment_status === 'refunded' ? (
                <Badge tone="danger">
                  Refunded ({formatPaymentMethod(selectedOrder.payment_method || 'cash')})
                </Badge>
              ) : selectedOrder.payment_method === 'credit' ? (
                <Badge tone="warning">
                  Udhar{selectedOrder.customer_name ? ` – ${selectedOrder.customer_name}` : ''}
                </Badge>
              ) : (
                <Badge tone="warning">Pending</Badge>
              )}
              {selectedOrder.cashier_name && (
                <Badge tone="neutral">
                  Cashier: {selectedOrder.cashier_name}
                </Badge>
              )}
            </div>

            {(selectedOrder.customer_name ||
              selectedOrder.customer_phone ||
              selectedOrder.delivery_address) && (
              <div className="p-3 rounded-xl bg-[var(--pos-surface)] border border-[var(--pos-border)] text-xs space-y-1">
                {selectedOrder.customer_name && (
                  <p>
                    <span className="font-semibold text-[var(--pos-muted)]">
                      Customer:{' '}
                    </span>
                    <span className="font-bold">{selectedOrder.customer_name}</span>
                  </p>
                )}
                {selectedOrder.customer_phone && (
                  <p>
                    <span className="font-semibold text-[var(--pos-muted)]">
                      Phone:{' '}
                    </span>
                    <span>{selectedOrder.customer_phone}</span>
                  </p>
                )}
                {selectedOrder.delivery_address && (
                  <p>
                    <span className="font-semibold text-[var(--pos-muted)]">
                      Address:{' '}
                    </span>
                    <span>{selectedOrder.delivery_address}</span>
                  </p>
                )}
              </div>
            )}

            <div className="rounded-xl border border-[var(--pos-border)] overflow-hidden">
              <table className="w-full text-sm text-left">
                <thead className="bg-[var(--pos-surface)] text-xs uppercase text-[var(--pos-muted)]">
                  <tr>
                    <th className="px-3 py-2">Item</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2 text-right">Rate</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--pos-border)]">
                  {(selectedOrder.items || []).map((it, idx) => (
                    <tr key={idx}>
                      <td className="px-3 py-2">
                        <p className="font-semibold">
                          {it.item_name}
                          {it.variant_name ? ` (${it.variant_name})` : ''}
                        </p>
                        {it.notes && (
                          <p className="text-xs text-[var(--pos-muted)]">
                            Note: {it.notes}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">{it.qty}</td>
                      <td className="px-3 py-2 text-right">
                        {formatRs(it.unit_price)}
                      </td>
                      <td className="px-3 py-2 text-right font-bold">
                        {formatRs(it.line_total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="p-3.5 rounded-xl bg-[var(--pos-surface)] border border-[var(--pos-border)] space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-[var(--pos-muted)]">Subtotal</span>
                <span className="font-semibold">{formatRs(selectedOrder.subtotal)}</span>
              </div>
              {Number(selectedOrder.discount || 0) > 0 && (
                <div className="flex justify-between text-[#DC2626] dark:text-red-400">
                  <span>Discount</span>
                  <span>-{formatRs(selectedOrder.discount)}</span>
                </div>
              )}
              {Number(selectedOrder.tax_amount || 0) > 0 && (
                <div className="flex justify-between">
                  <span className="text-[var(--pos-muted)]">
                    Tax ({selectedOrder.tax_percent || 0}%)
                  </span>
                  <span>{formatRs(selectedOrder.tax_amount)}</span>
                </div>
              )}
              {Number(selectedOrder.service_charge || 0) > 0 && (
                <div className="flex justify-between">
                  <span className="text-[var(--pos-muted)]">Service Charge</span>
                  <span>{formatRs(selectedOrder.service_charge)}</span>
                </div>
              )}
              {Number(selectedOrder.delivery_charge || 0) > 0 && (
                <div className="flex justify-between">
                  <span className="text-[var(--pos-muted)]">Delivery Charge</span>
                  <span>{formatRs(selectedOrder.delivery_charge)}</span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-[var(--pos-border)] text-base font-extrabold">
                <span>Total</span>
                <span className="text-[#EA580C]">{formatRs(selectedOrder.total)}</span>
              </div>
              {selectedOrder.amount_received !== null &&
                selectedOrder.amount_received !== undefined && (
                  <div className="flex justify-between pt-2 border-t border-[var(--pos-border)]">
                    <span className="text-[var(--pos-muted)]">Cash Received</span>
                    <span className="font-semibold">
                      {formatRs(selectedOrder.amount_received)}
                    </span>
                  </div>
                )}
              {selectedOrder.amount_received !== null &&
                selectedOrder.amount_received !== undefined &&
                Number(selectedOrder.amount_received) >
                  Number(selectedOrder.total || 0) && (
                  <div className="flex justify-between text-[#16A34A] dark:text-emerald-400">
                    <span>Change</span>
                    <span className="font-semibold">
                      {formatRs(
                        Number(selectedOrder.amount_received) -
                          Number(selectedOrder.total || 0)
                      )}
                    </span>
                  </div>
                )}
            </div>
          </div>
        )}
      </Modal>

      {/* Shift Z-Report Modal */}
      <Modal
        open={Boolean(selectedShift)}
        onClose={() => setSelectedShift(null)}
        title={selectedShift ? `Shift #${selectedShift.id} Z-Report` : 'Z-Report'}
        subtitle={
          selectedShift?.closed_at
            ? `Closed ${new Date(selectedShift.closed_at).toLocaleString('en-PK')}`
            : ''
        }
        size="md"
        footer={
          <Button variant="secondary" onClick={() => setSelectedShift(null)}>
            Close
          </Button>
        }
      >
        {selectedShift && (
          <ZReportCard title={`Shift #${selectedShift.id}`} report={selectedShift} />
        )}
      </Modal>
    </div>
  );
}
