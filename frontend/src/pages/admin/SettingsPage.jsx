import { useCallback, useEffect, useState } from 'react';
import { Database, Printer, Save } from 'lucide-react';
import { api } from '../../api';
import {
  Button,
  Card,
  ErrorBanner,
  Input,
  LoadingSkeleton,
  PageHeader,
  SuccessBanner,
} from '../../components';

export default function SettingsPage() {
  const [form, setForm] = useState({
    restaurant_name: '',
    address: '',
    phone: '',
    receipt_footer: '',
    tax_percent: '0',
    service_charge_percent: '0',
    delivery_charge: '0',
    cashier_printer: '',
    kitchen_printer_ip: '',
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingPrinter, setTestingPrinter] = useState(null);
  const [backups, setBackups] = useState([]);
  const [backupsLoading, setBackupsLoading] = useState(true);
  const [backingUp, setBackingUp] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadSettings = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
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
          cashier_printer: data.cashier_printer || '',
          kitchen_printer_ip: data.kitchen_printer_ip || '',
        });
      }
    } catch (err) {
      setError(err.message || 'Failed to load settings');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadBackups = useCallback(async () => {
    try {
      const list = await api.getBackups();
      setBackups(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err.message || 'Failed to load backups');
    } finally {
      setBackupsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
    loadBackups();
  }, [loadSettings, loadBackups]);

  const handleBackupNow = async () => {
    setError('');
    setSuccess('');
    try {
      setBackingUp(true);
      const res = await api.runBackup();
      setSuccess(`Backup created: ${res?.name || 'done'}`);
      await loadBackups();
    } catch (err) {
      setError(err.message || 'Backup failed');
    } finally {
      setBackingUp(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!form.restaurant_name.trim()) {
      setError('Restaurant name is required.');
      return;
    }
    const tax = Number(form.tax_percent);
    const service = Number(form.service_charge_percent);
    const delivery = Number(form.delivery_charge);
    if (
      Number.isNaN(tax) ||
      tax < 0 ||
      Number.isNaN(service) ||
      service < 0 ||
      Number.isNaN(delivery) ||
      delivery < 0
    ) {
      setError('Tax %, service charge %, and delivery charge must be >= 0.');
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
        cashier_printer: form.cashier_printer.trim(),
        kitchen_printer_ip: form.kitchen_printer_ip.trim(),
      });
      setSuccess('Settings saved successfully.');
    } catch (err) {
      setError(err.message || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleTestPrinter = async (printer) => {
    try {
      setTestingPrinter(printer);
      setError('');
      setSuccess('');
      const res = await api.testPrinter(printer);
      setSuccess(
        res?.message ||
          `Test print sent to ${printer === 'cashier' ? 'cashier' : 'kitchen'} printer.`
      );
    } catch (err) {
      setError(err.message || `Failed to test ${printer} printer`);
    } finally {
      setTestingPrinter(null);
    }
  };

  const formatSize = (bytes) => {
    if (bytes === undefined || bytes === null) return '';
    const mb = bytes / (1024 * 1024);
    return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
  };

  const lastBackup = backups[0];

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

      <ErrorBanner message={error} onRetry={loadSettings} />
      <SuccessBanner message={success} onDismiss={() => setSuccess('')} />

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
                {testingPrinter === 'cashier'
                  ? 'Testing Cashier Printer...'
                  : 'Test Print (Cashier)'}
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
                {testingPrinter === 'kitchen'
                  ? 'Testing Kitchen Printer...'
                  : 'Test Print (Kitchen)'}
              </Button>
            </div>
          </div>
        </Card>

        <Card
          title="Backups"
          subtitle="Automatic daily database backup (last 30 kept)"
          action={
            <Button
              type="button"
              variant="secondary"
              disabled={backingUp}
              onClick={handleBackupNow}
            >
              <Database className="w-4 h-4" />
              {backingUp ? 'Backing up...' : 'Backup Now'}
            </Button>
          }
        >
          {backupsLoading ? (
            <p className="text-sm text-[var(--pos-muted)]">Checking backups...</p>
          ) : lastBackup ? (
            <div className="space-y-1">
              <div className="text-sm font-semibold text-[var(--pos-text)] break-all">
                {lastBackup.name}
              </div>
              <div className="text-xs text-[var(--pos-muted)]">
                Last backup: {new Date(lastBackup.date).toLocaleString()} ·{' '}
                {formatSize(lastBackup.size)}
                {backups.length > 1 ? ` · ${backups.length} backups stored` : ''}
              </div>
            </div>
          ) : (
            <p className="text-sm text-[var(--pos-muted)]">
              No backups found yet — click Backup Now to create one.
            </p>
          )}
        </Card>
      </form>
    </div>
  );
}
