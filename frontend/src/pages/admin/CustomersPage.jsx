import { useCallback, useEffect, useState } from 'react';
import { Edit2, Eye, Plus, Search, UserCheck, UserX } from 'lucide-react';
import { api } from '../../api';
import {
  Badge,
  Button,
  Card,
  ErrorBanner,
  Input,
  LoadingSkeleton,
  Modal,
  PageHeader,
  Table,
  formatRs,
  useToast,
} from '../../components';

export default function CustomersPage() {
  const toast = useToast();
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [formName, setFormName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formLimit, setFormLimit] = useState('0');
  const [saving, setSaving] = useState(false);

  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('cash');
  const [payNote, setPayNote] = useState('');
  const [paying, setPaying] = useState(false);
  const [confirmVoidId, setConfirmVoidId] = useState(null);
  const [voiding, setVoiding] = useState(false);

  const loadCustomers = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const list = await api.getCustomers();
      setCustomers(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err.message || 'Failed to load customers');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  const openCreate = () => {
    setEditing(null);
    setFormName('');
    setFormPhone('');
    setFormLimit('0');
    setFormOpen(true);
  };

  const openEdit = (cust) => {
    setEditing(cust);
    setFormName(cust.name || '');
    setFormPhone(cust.phone || '');
    setFormLimit(cust.credit_limit == null ? '0' : String(cust.credit_limit));
    setFormOpen(true);
  };

  const handleSaveCustomer = async (e) => {
    e.preventDefault();
    if (!formName.trim() || !formPhone.trim()) {
      toast.error('Name and phone are required.');
      return;
    }
    const limitNum = formLimit === '' ? 0 : Number(formLimit);
    if (!Number.isFinite(limitNum) || limitNum < 0) {
      toast.error('Credit limit must be 0 (no limit) or a positive number.');
      return;
    }

    try {
      setSaving(true);
      if (editing) {
        await api.updateCustomer(editing.id, {
          name: formName.trim(),
          phone: formPhone.trim(),
          credit_limit: limitNum,
        });
        toast.success('Customer updated.');
      } else {
        await api.createCustomer({
          name: formName.trim(),
          phone: formPhone.trim(),
          credit_limit: limitNum,
        });
        toast.success('Customer created.');
      }
      setFormOpen(false);
      await loadCustomers();
    } catch (err) {
      toast.error(err.message || 'Failed to save customer');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (cust) => {
    try {
      await api.updateCustomer(cust.id, { is_active: !cust.is_active });
      toast.success(cust.is_active ? 'Customer deactivated.' : 'Customer reactivated.');
      await loadCustomers();
    } catch (err) {
      toast.error(err.message || 'Failed to update customer status');
    }
  };

  const openDetail = async (cust) => {
    try {
      setDetailLoading(true);
      setConfirmVoidId(null);
      setPayAmount('');
      setPayMethod('cash');
      setPayNote('');
      const data = await api.getCustomer(cust.id);
      setDetail(data);
    } catch (err) {
      toast.error(err.message || 'Failed to load customer ledger');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleRecordPayment = async (e) => {
    e.preventDefault();
    if (!detail) return;
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error('Amount must be greater than 0.');
      return;
    }
    if (amt > Number(detail.balance || 0)) {
      toast.error(`Amount cannot exceed balance (${formatRs(detail.balance)}).`);
      return;
    }
    try {
      setPaying(true);
      await api.recordCustomerPayment(detail.id, {
        amount: amt,
        method: payMethod,
        ...(payNote.trim() ? { note: payNote.trim() } : {}),
      });
      toast.success(`Recorded ${formatRs(amt)} payment.`);
      setPayAmount('');
      setPayNote('');
      await Promise.all([openDetail(detail), loadCustomers()]);
    } catch (err) {
      toast.error(err.message || 'Failed to record payment');
    } finally {
      setPaying(false);
    }
  };

  const handleVoidPayment = async (paymentId) => {
    if (!detail) return;
    try {
      setVoiding(true);
      await api.voidCustomerPayment(paymentId);
      toast.success('Payment voided.');
      setConfirmVoidId(null);
      await Promise.all([openDetail(detail), loadCustomers()]);
    } catch (err) {
      toast.error(err.message || 'Failed to void payment');
    } finally {
      setVoiding(false);
    }
  };

  const filtered = customers.filter((c) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      String(c.name || '').toLowerCase().includes(q) ||
      String(c.phone || '').toLowerCase().includes(q)
    );
  });

  if (loading) {
    return (
      <div>
        <PageHeader title="Customers (Udhar)" subtitle="Manage credit customers and balances" />
        <LoadingSkeleton rows={4} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customers (Udhar)"
        subtitle="Manage Udhar customers, balances, and payment recoveries"
        actions={
          <Button onClick={openCreate}>
            <Plus className="w-4 h-4" />
            Add Customer
          </Button>
        }
      />

      <ErrorBanner message={error} onRetry={loadCustomers} />

      <Card>
        <div className="relative max-w-sm">
          <Search className="w-4 h-4 text-[var(--pos-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or phone..."
            className="w-full h-11 pl-9 pr-3 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] text-sm text-[var(--pos-text)]"
          />
        </div>
      </Card>

      <Table
        columns={[
          { key: 'name', label: 'Customer', render: (r) => <span className="font-bold">{r.name}</span> },
          { key: 'phone', label: 'Phone' },
          {
            key: 'credit_limit',
            label: 'Credit Limit',
            render: (r) => (r.credit_limit == null ? 'No limit' : formatRs(r.credit_limit)),
          },
          {
            key: 'balance',
            label: 'Balance',
            render: (r) => (
              <span className={`font-extrabold ${Number(r.balance) > 0 ? 'text-[#EA580C]' : ''}`}>
                {formatRs(r.balance)}
              </span>
            ),
          },
          {
            key: 'is_active',
            label: 'Status',
            render: (r) => (
              <Badge tone={r.is_active ? 'success' : 'neutral'}>
                {r.is_active ? 'Active' : 'Inactive'}
              </Badge>
            ),
          },
          {
            key: 'actions',
            label: 'Actions',
            render: (r) => (
              <div className="flex items-center gap-1.5">
                <Button variant="secondary" size="sm" onClick={() => openDetail(r)}>
                  <Eye className="w-3.5 h-3.5" />
                  Ledger
                </Button>
                <Button variant="secondary" size="sm" onClick={() => openEdit(r)}>
                  <Edit2 className="w-3.5 h-3.5" />
                  Edit
                </Button>
                <Button variant="secondary" size="sm" onClick={() => handleToggleActive(r)}>
                  {r.is_active ? (
                    <>
                      <UserX className="w-3.5 h-3.5" />
                      Deactivate
                    </>
                  ) : (
                    <>
                      <UserCheck className="w-3.5 h-3.5" />
                      Reactivate
                    </>
                  )}
                </Button>
              </div>
            ),
          },
        ]}
        data={filtered}
        emptyTitle="No customers found."
      />

      {/* Create / Edit Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Edit Customer' : 'Add Customer'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form="customer-form" disabled={saving}>
              {saving ? 'Saving...' : 'Save Customer'}
            </Button>
          </>
        }
      >
        <form id="customer-form" onSubmit={handleSaveCustomer} className="space-y-4">
          <Input
            id="cust-name"
            label="Customer Name"
            required
            value={formName}
            onChange={(e) => setFormName(e.target.value)}
          />
          <Input
            id="cust-phone"
            label="Phone Number"
            required
            value={formPhone}
            onChange={(e) => setFormPhone(e.target.value)}
          />
          <Input
            id="cust-limit"
            label="Credit Limit (Rs, 0 = no limit)"
            type="number"
            min="0"
            step="100"
            value={formLimit}
            onChange={(e) => setFormLimit(e.target.value)}
          />
        </form>
      </Modal>

      {/* Customer Detail / Ledger Modal */}
      <Modal
        open={Boolean(detail || detailLoading)}
        onClose={() => {
          setDetail(null);
          setConfirmVoidId(null);
        }}
        title={detail ? `${detail.name} — Ledger` : 'Customer Ledger'}
        footer={
          <Button
            variant="secondary"
            onClick={() => {
              setDetail(null);
              setConfirmVoidId(null);
            }}
          >
            Close
          </Button>
        }
      >
        {detailLoading && !detail ? (
          <LoadingSkeleton rows={3} />
        ) : (
          detail && (
            <div className="space-y-4 text-sm">
              <div className="rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] p-3.5 flex items-center justify-between">
                <div>
                  <p className="text-xs text-[var(--pos-muted)]">Outstanding Balance</p>
                  <p className="text-xl font-extrabold text-[#EA580C]">{formatRs(detail.balance)}</p>
                </div>
                <div className="text-right text-xs text-[var(--pos-muted)]">
                  <p>Credit Orders: {formatRs(detail.credit_orders_total)}</p>
                  <p>Payments: {formatRs(detail.payments_total)}</p>
                </div>
              </div>

              {Number(detail.balance) > 0 && (
                <form onSubmit={handleRecordPayment} className="rounded-xl border border-[var(--pos-border)] p-3.5 space-y-2.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-[var(--pos-muted)]">
                    Receive Payment (Wapsi)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      placeholder="Amount (Rs)"
                      className="h-10 px-3 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-surface)] text-sm"
                    />
                    <select
                      value={payMethod}
                      onChange={(e) => setPayMethod(e.target.value)}
                      className="h-10 px-3 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-surface)] text-sm"
                    >
                      <option value="cash">Cash</option>
                      <option value="card">Card</option>
                      <option value="online">Online</option>
                    </select>
                    <input
                      type="text"
                      value={payNote}
                      onChange={(e) => setPayNote(e.target.value)}
                      placeholder="Note (optional)"
                      className="h-10 px-3 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-surface)] text-sm"
                    />
                  </div>
                  <Button type="submit" size="sm" disabled={paying}>
                    {paying ? 'Recording...' : 'Record Payment'}
                  </Button>
                </form>
              )}

              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[var(--pos-muted)] mb-1.5">
                  Credit Orders ({detail.credit_orders?.length || 0})
                </p>
                <div className="divide-y divide-[var(--pos-border)] rounded-xl border border-[var(--pos-border)] text-xs max-h-40 overflow-y-auto">
                  {(detail.credit_orders || []).length === 0 ? (
                    <p className="p-3 text-[var(--pos-muted)]">No credit orders.</p>
                  ) : (
                    detail.credit_orders.map((o) => (
                      <div key={o.id} className="p-2.5 flex justify-between">
                        <span>
                          Order #{o.order_no} ({o.order_date})
                          {o.status === 'cancelled' ? ' · Cancelled' : ''}
                        </span>
                        <span className="font-bold">{formatRs(o.total)}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[var(--pos-muted)] mb-1.5">
                  Payments ({detail.payments?.length || 0})
                </p>
                <div className="divide-y divide-[var(--pos-border)] rounded-xl border border-[var(--pos-border)] text-xs max-h-48 overflow-y-auto">
                  {(detail.payments || []).length === 0 ? (
                    <p className="p-3 text-[var(--pos-muted)]">No payments.</p>
                  ) : (
                    detail.payments.map((p) => (
                      <div key={p.id} className="p-2.5 flex items-center justify-between gap-2">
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
                        <div className="flex items-center gap-2">
                          <span className={`font-bold ${p.voided_at ? 'line-through text-[var(--pos-muted)]' : 'text-[#16A34A]'}`}>
                            {formatRs(p.amount)}
                          </span>
                          {!p.voided_at && (
                            confirmVoidId === p.id ? (
                              <div className="flex items-center gap-1">
                                <Button
                                  size="sm"
                                  variant="danger"
                                  disabled={voiding}
                                  onClick={() => handleVoidPayment(p.id)}
                                >
                                  Confirm Void
                                </Button>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={voiding}
                                  onClick={() => setConfirmVoidId(null)}
                                >
                                  Cancel
                                </Button>
                              </div>
                            ) : (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => setConfirmVoidId(p.id)}
                              >
                                Void
                              </Button>
                            )
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )
        )}
      </Modal>
    </div>
  );
}
