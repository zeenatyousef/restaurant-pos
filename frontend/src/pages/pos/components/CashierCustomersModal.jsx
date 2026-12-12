import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Banknote, CreditCard, Search, Smartphone, X } from 'lucide-react';
import { api } from '../../../api';

function formatPrice(amount) {
  return `Rs ${Number(amount || 0).toLocaleString('en-PK')}`;
}

export default function CashierCustomersModal({ open, onClose, onShowToast }) {
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('cash');
  const [payNote, setPayNote] = useState('');
  const [payError, setPayError] = useState('');
  const [paying, setPaying] = useState(false);

  const loadList = useCallback(async () => {
    try {
      setLoading(true);
      const list = await api.getCustomers();
      setCustomers(Array.isArray(list) ? list : []);
    } catch (err) {
      onShowToast?.('error', err?.message || 'Failed to load customers');
    } finally {
      setLoading(false);
    }
  }, [onShowToast]);

  const loadDetail = useCallback(async (id) => {
    try {
      setDetailLoading(true);
      const data = await api.getCustomer(id);
      setDetail(data);
    } catch (err) {
      onShowToast?.('error', err?.message || 'Failed to load customer details');
    } finally {
      setDetailLoading(false);
    }
  }, [onShowToast]);

  useEffect(() => {
    if (!open) return;
    setSelectedId(null);
    setDetail(null);
    setPayError('');
    loadList();
  }, [open, loadList]);

  useEffect(() => {
    if (!open || !selectedId) return;
    setPayAmount('');
    setPayMethod('cash');
    setPayNote('');
    setPayError('');
    loadDetail(selectedId);
  }, [open, selectedId, loadDetail]);

  if (!open) return null;

  const filtered = customers.filter((c) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      String(c.name || '').toLowerCase().includes(q) ||
      String(c.phone || '').toLowerCase().includes(q)
    );
  });

  const handleReceivePayment = async (e) => {
    e.preventDefault();
    setPayError('');
    const balance = Number(detail?.balance || 0);
    const num = Number(payAmount);
    if (!Number.isFinite(num) || num <= 0) {
      setPayError('Amount must be greater than 0.');
      return;
    }
    if (num > balance) {
      setPayError(`Amount cannot exceed balance (${formatPrice(balance)}).`);
      return;
    }

    try {
      setPaying(true);
      await api.recordCustomerPayment(detail.id, {
        amount: num,
        method: payMethod,
        ...(payNote.trim() ? { note: payNote.trim() } : {}),
      });
      onShowToast?.('success', `Recorded ${formatPrice(num)} payment for ${detail.name}`);
      setPayAmount('');
      setPayNote('');
      await Promise.all([loadDetail(detail.id), loadList()]);
    } catch (err) {
      setPayError(err?.message || 'Failed to record payment');
    } finally {
      setPaying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="cashier-customers-title"
    >
      <div
        className="w-full sm:max-w-2xl max-h-[90vh] flex flex-col bg-[var(--pos-card)] rounded-t-2xl sm:rounded-2xl shadow-2xl border border-[var(--pos-border)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[var(--pos-border)] bg-[var(--pos-surface)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {selectedId && (
              <button
                type="button"
                onClick={() => {
                  setSelectedId(null);
                  setDetail(null);
                }}
                className="w-9 h-9 rounded-xl bg-[var(--pos-card)] border border-[var(--pos-border)] flex items-center justify-center text-[var(--pos-text)] cursor-pointer"
                aria-label="Back to customers"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="min-w-0">
              <h2 id="cashier-customers-title" className="text-lg font-bold text-[var(--pos-text)] truncate">
                {detail ? detail.name : 'Udhar Customers'}
              </h2>
              <p className="text-xs text-[var(--pos-muted)] truncate">
                {detail ? `${detail.phone} · Balance: ${formatPrice(detail.balance)}` : 'View balances & receive Udhar wapsi'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-xl bg-[var(--pos-card)] border border-[var(--pos-border)] flex items-center justify-center text-[var(--pos-text)] cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-[var(--pos-bg)]">
          {!selectedId ? (
            <>
              <div className="relative">
                <Search className="w-4 h-4 text-[var(--pos-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by name or phone"
                  className="w-full h-11 pl-9 pr-3 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-card)] text-sm text-[var(--pos-text)]"
                />
              </div>

              {loading ? (
                <p className="text-sm text-[var(--pos-muted)] py-6 text-center">Loading customers...</p>
              ) : filtered.length === 0 ? (
                <p className="text-sm text-[var(--pos-muted)] py-6 text-center">No customers found.</p>
              ) : (
                <div className="divide-y divide-[var(--pos-border)] rounded-2xl border border-[var(--pos-border)] bg-[var(--pos-card)]">
                  {filtered.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedId(c.id)}
                      className="w-full p-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--pos-surface)] cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[var(--pos-text)] truncate">{c.name}</p>
                        <p className="text-xs text-[var(--pos-muted)]">{c.phone}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className={`text-sm font-extrabold ${Number(c.balance) > 0 ? 'text-[#EA580C]' : 'text-[var(--pos-muted)]'}`}>
                          {formatPrice(c.balance)}
                        </p>
                        <p className="text-[11px] text-[var(--pos-muted)]">Balance</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : detailLoading || !detail ? (
            <p className="text-sm text-[var(--pos-muted)] py-6 text-center">Loading customer ledger...</p>
          ) : (
            <>
              <div className="rounded-2xl border border-[var(--pos-border)] bg-[var(--pos-card)] p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[var(--pos-muted)]">Outstanding Balance</p>
                  <p className="text-2xl font-extrabold text-[#EA580C] mt-0.5">{formatPrice(detail.balance)}</p>
                </div>
                <div className="text-right text-xs text-[var(--pos-muted)] space-y-0.5">
                  <p>Credit Orders: {formatPrice(detail.credit_orders_total)}</p>
                  <p>Payments: {formatPrice(detail.payments_total)}</p>
                </div>
              </div>

              {Number(detail.balance) > 0 && (
                <form onSubmit={handleReceivePayment} className="rounded-2xl border border-[var(--pos-border)] bg-[var(--pos-card)] p-4 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--pos-muted)]">
                    Receive Payment (Wapsi)
                  </h3>
                  {payError && (
                    <p role="alert" className="text-xs font-semibold text-[#DC2626]">
                      {payError}
                    </p>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="wapsi-amount" className="block text-xs font-semibold text-[var(--pos-muted)] mb-1">
                        Amount (Rs)
                      </label>
                      <input
                        id="wapsi-amount"
                        type="number"
                        min="1"
                        step="1"
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                        placeholder={`Max ${detail.balance}`}
                        className="w-full h-11 px-3 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] text-sm font-bold text-[var(--pos-text)]"
                      />
                    </div>
                    <div>
                      <span className="block text-xs font-semibold text-[var(--pos-muted)] mb-1">Method</span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {[
                          { value: 'cash', label: 'Cash', Icon: Banknote },
                          { value: 'card', label: 'Card', Icon: CreditCard },
                          { value: 'online', label: 'Online', Icon: Smartphone },
                        ].map(({ value, label, Icon }) => (
                          <button
                            key={value}
                            type="button"
                            onClick={() => setPayMethod(value)}
                            className={`h-11 rounded-xl text-xs font-bold flex items-center justify-center gap-1 border cursor-pointer ${
                              payMethod === value
                                ? 'bg-[#0F172A] dark:bg-[#EA580C] text-white border-transparent'
                                : 'bg-[var(--pos-surface)] border-[var(--pos-border)] text-[var(--pos-text)]'
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                            <span>{label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={payNote}
                    onChange={(e) => setPayNote(e.target.value)}
                    placeholder="Optional note (e.g. partial wapsi)"
                    className="w-full h-10 px-3 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] text-sm text-[var(--pos-text)]"
                  />
                  <button
                    type="submit"
                    disabled={paying}
                    className="w-full h-11 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
                  >
                    {paying ? 'Recording...' : 'Record Payment'}
                  </button>
                </form>
              )}

              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--pos-muted)]">
                  Credit Orders ({detail.credit_orders?.length || 0})
                </h3>
                <div className="divide-y divide-[var(--pos-border)] rounded-xl border border-[var(--pos-border)] bg-[var(--pos-card)] text-xs">
                  {(detail.credit_orders || []).length === 0 ? (
                    <p className="p-3 text-[var(--pos-muted)]">No credit orders yet.</p>
                  ) : (
                    detail.credit_orders.map((o) => (
                      <div key={o.id} className="p-3 flex items-center justify-between">
                        <div>
                          <span className="font-bold">Order #{o.order_no}</span>
                          <span className="text-[var(--pos-muted)] ml-2">{o.order_date}</span>
                          {o.status === 'cancelled' && (
                            <span className="ml-2 text-[#DC2626] font-semibold">(Cancelled)</span>
                          )}
                        </div>
                        <span className="font-bold">{formatPrice(o.total)}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--pos-muted)]">
                  Payments ({detail.payments?.length || 0})
                </h3>
                <div className="divide-y divide-[var(--pos-border)] rounded-xl border border-[var(--pos-border)] bg-[var(--pos-card)] text-xs">
                  {(detail.payments || []).length === 0 ? (
                    <p className="p-3 text-[var(--pos-muted)]">No payments recorded yet.</p>
                  ) : (
                    detail.payments.map((p) => (
                      <div key={p.id} className="p-3 flex items-center justify-between gap-2">
                        <div>
                          <span className={`font-bold uppercase ${p.voided_at ? 'line-through text-[var(--pos-muted)]' : ''}`}>
                            {p.method}
                          </span>
                          {p.order_id && p.order_no && (
                            <span className="ml-2 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-orange-100 dark:bg-orange-950/50 text-[#EA580C]">
                              Paid at order #{p.order_no}
                            </span>
                          )}
                          {p.note && <span className="text-[var(--pos-muted)] ml-2">{p.note}</span>}
                          {p.voided_at && <span className="ml-2 text-[#DC2626] font-semibold">(Voided)</span>}
                        </div>
                        <span className={`font-bold ${p.voided_at ? 'line-through text-[var(--pos-muted)]' : 'text-[#16A34A]'}`}>
                          {formatPrice(p.amount)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
