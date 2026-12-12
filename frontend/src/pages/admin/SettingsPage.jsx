import { useCallback, useEffect, useState } from 'react';
import { Printer, Save } from 'lucide-react';
import { api } from '../../api';
import {
  Button,
  Card,
  ErrorBanner,
  Input,
  LoadingSkeleton,
  PageHeader,
  useToast,
} from '../../components';

export default function SettingsPage() {
  const toast = useToast();
  const [form, setForm] = useState({
    restaurant_name: '',
    address: '',
    phone: '',
    receipt_footer: '',
    tax_percent: '0',
    service_charge_percent: '0',
    delivery_charge: '0',
    allow_credit: false,
    auto_print: true,
    cashier_printer: '',
    kitchen_printer_ip: '',
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingPrinter, setTestingPrinter] = useState(null);
  const [loadError, setLoadError] = useState('');

  const loadSettings = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError('');
      const data = await api.getSettings();
      if (data) {
        setForm({
          restaurant_name: data.restaurant_name || '',
          address: data.address || '',
          phone: data.phone || '',
          receipt_footer: data.receipt_footer || '',
          tax_percent: String(data.tax_percent ?? 0),
          service_charge_percent: String(data.service_charge_percent ?? 0),
          delivery_charge: String(data.delivery_charge ?? 0),
          allow_credit: data.allow_credit === true || data.allow_credit === 'true',
          auto_print: data.auto_print !== false && data.auto_print !== 'false',
          cashier_printer: data.cashier_printer || '',
          kitchen_printer_ip: data.kitchen_printer_ip || '',
        });
      }
    } catch (err) {
      setLoadError(err.message || 'Failed to load settings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleSave = async (e) => {
    e.preventDefault();

    if (!form.restaurant_name.trim()) {
      toast.error('Restaurant name is required.');
      return;
    }
    const tax = Number(form.tax_percent);
    const service = Number(form.service_charge_percent);
    const delivery = Number(form.delivery_charge);
    if (
      Number.isNaN(tax) ||
      tax < 0 ||
      tax > 100 ||
      Number.isNaN(service) ||
      service < 0 ||
      service > 100 ||
      Number.isNaN(delivery) ||
      delivery < 0
    ) {
      toast.error('Tax % and service charge % must be 0-100, and delivery charge >= 0.');
      return;
    }

    try {
      setSaving(true);
      await api.updateSettings({
        restaurant_name: form.restaurant_name.trim(),
        address: form.address.trim(),
        phone: form.phone.trim(),
        receipt_footer: form.receipt_footer.trim(),
        tax_percent: tax,
        service_charge_percent: service,
        delivery_charge: delivery,
        allow_credit: Boolean(form.allow_credit),
        auto_print: Boolean(form.auto_print),
        cashier_printer: form.cashier_printer.trim(),
        kitchen_printer_ip: form.kitchen_printer_ip.trim(),
      });
      toast.success('Settings saved successfully.');
    } catch (err) {
      toast.error(err.message || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleTestPrinter = async (printer) => {
    try {
      setTestingPrinter(printer);
      const res = await api.testPrinter(printer);
      toast.success(
        res?.message ||
          `Test print sent to ${printer === 'cashier' ? 'cashier' : 'kitchen'} printer.`
      );
    } catch (err) {
      toast.error(err.message || `Failed to test ${printer} printer`);
    } finally {
      setTestingPrinter(null);
    }
  };

  if (loading) {
    return (
      <div>
        <PageHeader
          title="Settings"
          subtitle="Restaurant details, billing charges, and thermal printer configuration"
        />
        <LoadingSkeleton rows={4} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Settings"
        subtitle="Restaurant details, charges, and thermal receipt printers"
        actions={
          <Button type="submit" form="settings-form" disabled={saving}>
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Settings'}
          </Button>
        }
      />

      <ErrorBanner message={loadError} onRetry={loadSettings} />

      <form id="settings-form" onSubmit={handleSave} className="space-y-5">
        <Card
          title="Restaurant &amp; Receipt Header"
          subtitle="Shown at the top and bottom of every customer slip"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              id="set-name"
              label="Restaurant Name"
              required
              value={form.restaurant_name}
              onChange={(e) =>
                setForm((p) => ({ ...p, restaurant_name: e.target.value }))
              }
            />
            <Input
              id="set-phone"
              label="Phone Number"
              value={form.phone}
              onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
            />
            <Input
              id="set-address"
              label="Address"
              className="sm:col-span-2"
              value={form.address}
              onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
            />
            <Input
              id="set-footer"
              label="Receipt Footer"
              className="sm:col-span-2"
              value={form.receipt_footer}
              onChange={(e) =>
                setForm((p) => ({ ...p, receipt_footer: e.target.value }))
              }
            />
          </div>
        </Card>

        <Card
          title="Billing &amp; Charges"
          subtitle="Default percentages and delivery fee applied to new orders"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Input
              id="set-tax"
              label="Tax (%)"
              type="number"
              min="0"
              max="100"
              step="0.5"
              value={form.tax_percent}
              onChange={(e) =>
                setForm((p) => ({ ...p, tax_percent: e.target.value }))
              }
            />
            <Input
              id="set-service"
              label="Service Charge (%)"
              type="number"
              min="0"
              max="100"
              step="0.5"
              value={form.service_charge_percent}
              onChange={(e) =>
                setForm((p) => ({ ...p, service_charge_percent: e.target.value }))
              }
            />
            <Input
              id="set-delivery"
              label="Delivery Charge (Rs)"
              type="number"
              min="0"
              step="10"
              value={form.delivery_charge}
              onChange={(e) =>
                setForm((p) => ({ ...p, delivery_charge: e.target.value }))
              }
            />
          </div>

          <div className="mt-4 pt-4 border-t border-[var(--pos-border)] flex items-center justify-between gap-4 rounded-xl bg-[var(--pos-surface)] p-3.5 border border-[var(--pos-border)]">
            <div className="min-w-0">
              <label
                htmlFor="set-allow-credit"
                className="text-sm font-bold text-[var(--pos-text)] cursor-pointer"
              >
                Udhar (Pay Later) ON/OFF
              </label>
              <p className="text-xs text-[var(--pos-muted)] mt-0.5">
                OFF = no new udhar orders; old balances and wapsi still work.
              </p>
            </div>
            <button
              id="set-allow-credit"
              type="button"
              role="switch"
              aria-checked={Boolean(form.allow_credit)}
              onClick={() =>
                setForm((p) => ({ ...p, allow_credit: !p.allow_credit }))
              }
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] ${
                form.allow_credit
                  ? 'bg-[#EA580C]'
                  : 'bg-slate-300 dark:bg-slate-600'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                  form.allow_credit ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="mt-3 flex items-center justify-between gap-4 rounded-xl bg-[var(--pos-surface)] p-3.5 border border-[var(--pos-border)]">
            <div className="min-w-0">
              <label
                htmlFor="set-auto-print"
                className="text-sm font-bold text-[var(--pos-text)] cursor-pointer"
              >
                Auto-print slips when an order is placed
              </label>
              <p className="text-xs text-[var(--pos-muted)] mt-0.5">
                OFF = cashier prints the receipt and the kitchen ticket with buttons.
              </p>
            </div>
            <button
              id="set-auto-print"
              type="button"
              role="switch"
              aria-checked={Boolean(form.auto_print)}
              onClick={() =>
                setForm((p) => ({ ...p, auto_print: !p.auto_print }))
              }
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] ${
                form.auto_print
                  ? 'bg-[#EA580C]'
                  : 'bg-slate-300 dark:bg-slate-600'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                  form.auto_print ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </Card>

        <Card
          title="Thermal Printers (80mm)"
          subtitle="Configure cashier (USB/Windows) and kitchen (LAN IP) printers"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-3">
              <Input
                id="set-cashier-printer"
                label="Cashier Printer Name (Windows)"
                value={form.cashier_printer}
                onChange={(e) =>
                  setForm((p) => ({ ...p, cashier_printer: e.target.value }))
                }
                placeholder="e.g. BlackCopper BC-85AC"
              />
              <Button
                variant="secondary"
                disabled={testingPrinter === 'cashier'}
                onClick={() => handleTestPrinter('cashier')}
              >
                <Printer className="w-4 h-4" />
                {testingPrinter === 'cashier' ? 'Printing...' : 'Test Print (Cashier)'}
              </Button>
            </div>

            <div className="space-y-3">
              <Input
                id="set-kitchen-ip"
                label="Kitchen Printer IP"
                value={form.kitchen_printer_ip}
                onChange={(e) =>
                  setForm((p) => ({ ...p, kitchen_printer_ip: e.target.value }))
                }
                placeholder="e.g. 192.168.1.50"
              />
              <Button
                variant="secondary"
                disabled={testingPrinter === 'kitchen'}
                onClick={() => handleTestPrinter('kitchen')}
              >
                <Printer className="w-4 h-4" />
                {testingPrinter === 'kitchen' ? 'Printing...' : 'Test Print (Kitchen)'}
              </Button>
            </div>
          </div>
        </Card>
      </form>
    </div>
  );
}
