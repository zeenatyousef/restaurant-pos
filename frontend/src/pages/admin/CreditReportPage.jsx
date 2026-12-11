import { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { api, getLocalDateString } from '../../api';
import {
  Badge,
  Button,
  Card,
  ErrorBanner,
  LoadingSkeleton,
  PageHeader,
  Table,
  formatRs,
  useToast,
} from '../../components';

export default function CreditReportPage() {
  const toast = useToast();
  const today = getLocalDateString();
  const [asOf, setAsOf] = useState(today);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);

  const loadReport = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const data = await api.getCreditReport({ as_of: asOf || undefined });
      setReport(data);
    } catch (err) {
      setError(err.message || 'Failed to load Udhar report');
    } finally {
      setLoading(false);
    }
  }, [asOf]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleExportCsv = async () => {
    try {
      setExporting(true);
      const csvText = await api.downloadCreditLedgerCsv({
        from: asOf ? `${asOf.slice(0, 7)}-01` : undefined,
        to: asOf || undefined,
      });
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `credit-ledger_${asOf || today}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success('Credit ledger CSV downloaded.');
    } catch (err) {
      toast.error(err.message || 'Failed to export credit ledger');
    } finally {
      setExporting(false);
    }
  };

  if (loading) {
    return (
      <div>
        <PageHeader title="Udhar Report" subtitle="Outstanding customer credit balances and ledger export" />
        <LoadingSkeleton rows={4} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Udhar Report"
        subtitle="Outstanding customer balances and credit ledger CSV export"
        actions={
          <Button variant="secondary" onClick={handleExportCsv} disabled={exporting}>
            <Download className="w-4 h-4" />
            {exporting ? 'Exporting...' : 'Export Credit Ledger CSV'}
          </Button>
        }
      />

      <ErrorBanner message={error} onRetry={loadReport} />

      <Card>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <label htmlFor="credit-as-of" className="block text-xs font-semibold text-[var(--pos-muted)] mb-1">
              As of Date
            </label>
            <input
              id="credit-as-of"
              type="date"
              value={asOf}
              onChange={(e) => setAsOf(e.target.value)}
              className="h-11 px-3 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] text-sm text-[var(--pos-text)]"
            />
          </div>
          <div className="flex gap-6">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--pos-muted)]">
                Total Outstanding
              </p>
              <p className="text-2xl font-extrabold text-[#EA580C]">
                {formatRs(report?.outstanding_total || 0)}
              </p>
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--pos-muted)]">
                Customers with Balance
              </p>
              <p className="text-2xl font-extrabold text-[var(--pos-text)]">
                {report?.customers_count ?? 0}
              </p>
            </div>
          </div>
        </div>
      </Card>

      <Table
        columns={[
          { key: 'name', label: 'Customer', render: (r) => <span className="font-bold">{r.name}</span> },
          { key: 'phone', label: 'Phone' },
          {
            key: 'credit_orders_total',
            label: 'Total Credit',
            render: (r) => formatRs(r.credit_orders_total),
          },
          {
            key: 'payments_total',
            label: 'Total Paid',
            render: (r) => formatRs(r.payments_total),
          },
          {
            key: 'balance',
            label: 'Outstanding',
            render: (r) => <span className="font-extrabold text-[#EA580C]">{formatRs(r.balance)}</span>,
          },
          {
            key: 'oldest_credit_order_date',
            label: 'Oldest Udhar',
            render: (r) => r.oldest_credit_order_date || '-',
          },
          {
            key: 'last_payment_date',
            label: 'Last Payment',
            render: (r) => r.last_payment_date || '-',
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
        ]}
        data={report?.customers || []}
        emptyTitle="No outstanding Udhar balances."
      />
    </div>
  );
}
