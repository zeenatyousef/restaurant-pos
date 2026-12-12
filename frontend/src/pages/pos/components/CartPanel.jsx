import { useState } from 'react';
import {
  Banknote,
  Bike,
  Clock,
  CreditCard,
  Minus,
  PauseCircle,
  Plus,
  Search,
  ShoppingBag,
  Smartphone,
  StickyNote,
  Trash2,
  UserPlus,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { containsUnprintableScript } from '../../../components/format.js';
import { validatePaidNow } from '../orderPricing.js';

const URDU_SCRIPT_WARNING =
  'Urdu script print nahi hogi. Roman Urdu ya English mein likhein.';

function formatPrice(amount) {
  return `Rs ${Number(amount).toLocaleString('en-PK')}`;
}

const ORDER_TYPES = [
  { value: 'dine_in', label: 'Dine-in', Icon: UtensilsCrossed },
  { value: 'takeaway', label: 'Takeaway', Icon: ShoppingBag },
  { value: 'delivery', label: 'Delivery', Icon: Bike },
];

const BASE_PAYMENT_METHODS = [
  { value: 'cash', label: 'Cash', Icon: Banknote },
  { value: 'card', label: 'Card', Icon: CreditCard },
  { value: 'online', label: 'Online', Icon: Smartphone },
];

const CREDIT_PAYMENT_METHOD = {
  value: 'credit',
  label: 'Udhar',
  Icon: Clock,
};

const QUICK_CASH_AMOUNTS = [500, 1000, 2000, 5000];
const QUICK_TABLES = ['1', '2', '3', '4', '5', '6', '7', '8'];
const QUICK_NOTES = ['No onion', 'Extra spicy', 'Less oil', 'Raita sep.'];

export default function CartPanel({
  items,
  subtotal,
  taxPercent = 0,
  taxAmount = 0,
  serviceChargePercent = 0,
  serviceCharge = 0,
  deliveryCharge = 0,
  total,
  orderType,
  onOrderTypeChange,
  tableNo,
  onTableNoChange,
  customerPhone,
  onCustomerPhoneChange,
  customerName,
  onCustomerNameChange,
  deliveryAddress,
  onDeliveryAddressChange,
  paymentMethod,
  onPaymentMethodChange,
  allowCredit = false,
  customers = [],
  customersLoading = false,
  selectedCustomerId = null,
  onSelectCustomer,
  onCreateCustomer,
  paidNow = '',
  onPaidNowChange,
  paidNowMethod = '',
  onPaidNowMethodChange,
  cashReceived,
  onCashReceivedChange,
  heldOrders = [],
  onHoldOrder,
  onRestoreHeldOrder,
  onDiscardHeldOrder,
  validationError,
  isOrderValid,
  submitting,
  isOffline,
  onPlaceOrder,
  onIncrement,
  onDecrement,
  onRemove,
  onUpdateNotes,
  onClear,
  onCloseMobile,
}) {
  const [focusedNoteKey, setFocusedNoteKey] = useState(null);
  const [customerSearch, setCustomerSearch] = useState('');
  const [showNewCustomerForm, setShowNewCustomerForm] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustError, setNewCustError] = useState('');
  const [creatingCust, setCreatingCust] = useState(false);
  const totalQty = items.reduce((sum, item) => sum + item.qty, 0);

  const appendQuickNote = (line, noteText) => {
    const existing = line.notes.trim();
    if (!existing) {
      onUpdateNotes(line.key, noteText);
      return;
    }
    if (existing.toLowerCase().includes(noteText.toLowerCase())) return;
    onUpdateNotes(line.key, `${existing}, ${noteText}`);
  };

  const parsedCash = Number(cashReceived);
  const hasCashInput = cashReceived !== '' && Number.isFinite(parsedCash) && parsedCash >= 0;
  const changeAmount = hasCashInput ? parsedCash - total : 0;
  const isCashShort = hasCashInput && parsedCash < total;
  const paymentMethods = allowCredit
    ? [...BASE_PAYMENT_METHODS, CREDIT_PAYMENT_METHOD]
    : BASE_PAYMENT_METHODS;
  const filteredCustomers = customerSearch.trim()
    ? customers.filter((c) => {
      const q = customerSearch.trim().toLowerCase();
      return (
        String(c.name || '').toLowerCase().includes(q) ||
        String(c.phone || '').toLowerCase().includes(q)
      );
    })
    : customers;
  const selectedCustomer = customers.find((c) => Number(c.id) === Number(selectedCustomerId)) || null;

  const handleCreateCustomerSubmit = async () => {
    setNewCustError('');
    if (!newCustName.trim()) {
      setNewCustError('Customer name is required');
      return;
    }
    if (!newCustPhone.trim()) {
      setNewCustError('Customer phone is required');
      return;
    }
    try {
      setCreatingCust(true);
      const created = await onCreateCustomer({
        name: newCustName.trim(),
        phone: newCustPhone.trim(),
      });
      if (created?.id) {
        onSelectCustomer?.(created);
        setNewCustName('');
        setNewCustPhone('');
        setShowNewCustomerForm(false);
      }
    } catch (err) {
      setNewCustError(err?.message || 'Failed to add customer');
    } finally {
      setCreatingCust(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[var(--pos-card)]">
      {/* Cart header */}
      <div className="px-4 py-3.5 border-b border-[var(--pos-border)] flex items-center justify-between gap-2 bg-[var(--pos-card)] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-base sm:text-lg font-bold text-[var(--pos-text)] truncate">
            Current Order
          </h2>
          <span className="shrink-0 text-xs font-bold px-2.5 py-0.5 rounded-full bg-orange-100 dark:bg-orange-950/60 text-[#EA580C] dark:text-orange-400">
            {totalQty}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {items.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="h-11 px-3 rounded-xl text-xs font-semibold text-[#DC2626] dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer transition duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
            >
              Clear
            </button>
          )}
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="md:hidden w-11 h-11 flex items-center justify-center rounded-xl bg-[var(--pos-surface)] border border-[var(--pos-border)] text-[var(--pos-text)] cursor-pointer transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
              aria-label="Close cart"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* Held orders tabs strip */}
      {heldOrders.length > 0 && (
        <div className="px-3 py-2 border-b border-[var(--pos-border)] bg-[var(--pos-surface)] shrink-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--pos-muted)] mb-1.5">
            Held Orders ({heldOrders.length})
          </p>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {heldOrders.map((held) => {
              const heldQty = held.items.reduce((s, i) => s + i.qty, 0);
              return (
                <div
                  key={held.id}
                  className="shrink-0 inline-flex items-center rounded-xl bg-[var(--pos-card)] border border-amber-300 dark:border-amber-700 shadow-xs overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => onRestoreHeldOrder(held.id)}
                    className="h-11 px-3 text-xs font-bold text-[var(--pos-text)] hover:text-[#EA580C] flex items-center gap-1.5 cursor-pointer transition duration-150"
                  >
                    <PauseCircle className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
                    <span>
                      {held.label} ({heldQty})
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDiscardHeldOrder(held.id)}
                    aria-label={`Discard held order ${held.label}`}
                    className="w-9 h-11 flex items-center justify-center border-l border-[var(--pos-border)] text-[var(--pos-muted)] hover:text-[#DC2626] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Scrollable cart lines + order details */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4 bg-[var(--pos-bg)]">
        {items.length === 0 ? (
          <div className="min-h-[180px] flex flex-col items-center justify-center text-center px-6 py-8 rounded-2xl border border-dashed border-[var(--pos-border)] bg-[var(--pos-card)]">
            <div
              aria-hidden="true"
              className="w-16 h-16 rounded-full bg-orange-50 dark:bg-orange-950/50 text-[#EA580C] flex items-center justify-center mb-3"
            >
              <ShoppingBag className="w-8 h-8" />
            </div>
            <p className="text-base font-bold text-[var(--pos-text)]">
              Your cart is empty
            </p>
            <p className="text-xs text-[var(--pos-muted)] mt-1 max-w-[220px]">
              Tap any menu item or deal from the menu to start building an order.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {items.map((line) => (
              <div
                key={line.key}
                className="rounded-2xl border border-[var(--pos-border)] bg-[var(--pos-card)] shadow-sm p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-sm font-semibold text-[var(--pos-text)] leading-snug break-words">
                        {line.name_en}
                      </span>
                      {line.variant_name && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-orange-100 dark:bg-orange-950/60 text-[#EA580C] dark:text-orange-400">
                          {line.variant_name}
                        </span>
                      )}
                      {line.type === 'deal' && (
                        <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-300 text-slate-950">
                          DEAL
                        </span>
                      )}
                    </div>

                    {line.name_ur && (
                      <p
                        dir="rtl"
                        lang="ur"
                        className="font-urdu text-sm text-[var(--pos-muted)] mt-0.5 break-words"
                      >
                        {line.name_ur}
                      </p>
                    )}

                    <p className="text-xs text-[var(--pos-muted)] mt-0.5">
                      {formatPrice(line.unit_price)} each
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onRemove(line.key)}
                    className="shrink-0 w-11 h-11 flex items-center justify-center rounded-xl text-[var(--pos-muted)] hover:text-[#DC2626] hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
                    aria-label={`Remove ${line.name_en}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {/* Rounded qty stepper + line total */}
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 bg-[var(--pos-surface)] rounded-full p-1 border border-[var(--pos-border)]">
                    <button
                      type="button"
                      onClick={() => onDecrement(line.key)}
                      className="w-11 h-11 flex items-center justify-center rounded-full bg-[var(--pos-card)] hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-[0.98] text-[var(--pos-text)] shadow-xs cursor-pointer transition duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
                      aria-label={`Decrease quantity of ${line.name_en}`}
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="min-w-[2rem] text-center text-base font-bold text-[var(--pos-text)]">
                      {line.qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => onIncrement(line.key)}
                      className="w-11 h-11 flex items-center justify-center rounded-full bg-[#EA580C] hover:bg-[#C2410C] active:scale-[0.98] text-white shadow-xs cursor-pointer transition duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
                      aria-label={`Increase quantity of ${line.name_en}`}
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  <span className="text-base font-extrabold text-[var(--pos-text)]">
                    {formatPrice(line.unit_price * line.qty)}
                  </span>
                </div>

                {/* Per-item notes with icon & 1-tap preset chips */}
                <div className="space-y-1.5">
                  <div className="relative">
                    <StickyNote
                      aria-hidden="true"
                      className="w-4 h-4 text-[var(--pos-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    />
                    <input
                      type="text"
                      value={line.notes}
                      onFocus={() => setFocusedNoteKey(line.key)}
                      onBlur={() =>
                        setFocusedNoteKey((prev) => (prev === line.key ? null : prev))
                      }
                      onChange={(e) => onUpdateNotes(line.key, e.target.value)}
                      placeholder="Add note (e.g. no onion)"
                      className="w-full h-11 pl-9 pr-3 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] text-base text-[var(--pos-text)] placeholder:text-[var(--pos-muted)] focus:outline-none focus:ring-2 focus:ring-[#EA580C] focus:border-[#EA580C] focus:bg-[var(--pos-card)] transition duration-150"
                    />
                  </div>
                  {focusedNoteKey === line.key && (
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_NOTES.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => appendQuickNote(line, preset)}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[var(--pos-surface)] border border-[var(--pos-border)] hover:border-[#EA580C] text-[11px] font-semibold text-[var(--pos-text)] cursor-pointer transition duration-150"
                        >
                          + {preset}
                        </button>
                      ))}
                    </div>
                  )}
                  <p className="text-[11px] font-medium text-[var(--pos-muted)] pl-1">
                    Roman Urdu ya English mein likhein (Urdu script print nahi hoti)
                  </p>
                  {containsUnprintableScript(line.notes) && (
                    <p
                      role="status"
                      className="text-[11px] font-medium text-amber-600 dark:text-amber-400 pl-1"
                    >
                      {URDU_SCRIPT_WARNING}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Order details */}
        <div className="rounded-2xl border border-[var(--pos-border)] bg-[var(--pos-card)] shadow-sm p-3.5 space-y-3.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--pos-muted)]">
            Order Details
          </h3>

          {/* Order type segmented control */}
          <div>
            <span className="block text-xs font-semibold text-[var(--pos-muted)] mb-1.5">
              Order Type
            </span>
            <div className="grid grid-cols-3 gap-1.5 bg-[var(--pos-surface)] p-1 rounded-xl border border-[var(--pos-border)]">
              {ORDER_TYPES.map(({ value, label, Icon }) => {
                const active = orderType === value;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => onOrderTypeChange(value)}
                    className={`h-11 px-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1 transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] cursor-pointer ${active
                      ? 'bg-[#0F172A] dark:bg-[#EA580C] text-white shadow-xs'
                      : 'text-[var(--pos-muted)] hover:text-[var(--pos-text)]'
                      }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Table number (dine_in only) with quick table pills */}
          {orderType === 'dine_in' && (
            <div className="space-y-2">
              <label
                htmlFor="pos-table-no"
                className="block text-xs font-semibold text-[var(--pos-muted)]"
              >
                Table Number <span className="text-[#DC2626]">*</span>
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {QUICK_TABLES.map((t) => {
                  const active = tableNo.trim() === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => onTableNoChange(t)}
                      className={`h-11 rounded-xl text-xs font-bold transition duration-150 active:scale-[0.98] cursor-pointer ${active
                        ? 'bg-[#EA580C] text-white shadow-xs'
                        : 'bg-[var(--pos-surface)] border border-[var(--pos-border)] text-[var(--pos-text)] hover:border-[#EA580C]'
                        }`}
                    >
                      T{t}
                    </button>
                  );
                })}
              </div>
              <input
                id="pos-table-no"
                type="text"
                value={tableNo}
                onChange={(e) => onTableNoChange(e.target.value)}
                placeholder="Or type table / hall (e.g. 12)"
                className="w-full h-11 px-3.5 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] text-base text-[var(--pos-text)] placeholder:text-[var(--pos-muted)] focus:outline-none focus:ring-2 focus:ring-[#EA580C] focus:border-[#EA580C] focus:bg-[var(--pos-card)] transition duration-150"
              />
              {containsUnprintableScript(tableNo) && (
                <p
                  role="status"
                  className="text-[11px] font-medium text-amber-600 dark:text-amber-400 mt-1 pl-1"
                >
                  {URDU_SCRIPT_WARNING}
                </p>
              )}
            </div>
          )}

          {/* Customer name, phone & address (delivery only) */}
          {orderType === 'delivery' && (
            <div className="space-y-2.5">
              <div>
                <label
                  htmlFor="pos-customer-name"
                  className="block text-xs font-semibold text-[var(--pos-muted)] mb-1"
                >
                  Customer Name
                </label>
                <input
                  id="pos-customer-name"
                  type="text"
                  value={customerName || ''}
                  onChange={(e) => onCustomerNameChange(e.target.value)}
                  placeholder="Optional (Roman Urdu / English)"
                  className="w-full h-11 px-3.5 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] text-base text-[var(--pos-text)] placeholder:text-[var(--pos-muted)] focus:outline-none focus:ring-2 focus:ring-[#EA580C] focus:border-[#EA580C] focus:bg-[var(--pos-card)] transition duration-150"
                />
                {containsUnprintableScript(customerName) && (
                  <p
                    role="status"
                    className="text-[11px] font-medium text-amber-600 dark:text-amber-400 mt-1 pl-1"
                  >
                    {URDU_SCRIPT_WARNING}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="pos-customer-phone"
                  className="block text-xs font-semibold text-[var(--pos-muted)] mb-1"
                >
                  Customer Phone <span className="text-[#DC2626]">*</span>
                </label>
                <input
                  id="pos-customer-phone"
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => onCustomerPhoneChange(e.target.value)}
                  placeholder="03xx-xxxxxxx"
                  className="w-full h-11 px-3.5 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] text-base text-[var(--pos-text)] placeholder:text-[var(--pos-muted)] focus:outline-none focus:ring-2 focus:ring-[#EA580C] focus:border-[#EA580C] focus:bg-[var(--pos-card)] transition duration-150"
                />
              </div>

              <div>
                <label
                  htmlFor="pos-delivery-address"
                  className="block text-xs font-semibold text-[var(--pos-muted)] mb-1"
                >
                  Delivery Address <span className="text-[#DC2626]">*</span>
                </label>
                <textarea
                  id="pos-delivery-address"
                  rows={2}
                  value={deliveryAddress}
                  onChange={(e) => onDeliveryAddressChange(e.target.value)}
                  placeholder="House, street, area (Roman Urdu / English)"
                  className="w-full px-3.5 py-2 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] text-base text-[var(--pos-text)] placeholder:text-[var(--pos-muted)] focus:outline-none focus:ring-2 focus:ring-[#EA580C] focus:border-[#EA580C] focus:bg-[var(--pos-card)] resize-none transition duration-150"
                />
                {containsUnprintableScript(deliveryAddress) && (
                  <p
                    role="status"
                    className="text-[11px] font-medium text-amber-600 dark:text-amber-400 mt-1 pl-1"
                  >
                    {URDU_SCRIPT_WARNING}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Payment method segmented */}
          <div>
            <span className="block text-xs font-semibold text-[var(--pos-muted)] mb-1.5">
              Payment Method
            </span>
            <div
              className={`grid ${allowCredit ? 'grid-cols-2' : 'grid-cols-3'
                } gap-1.5 bg-[var(--pos-surface)] p-1 rounded-xl border border-[var(--pos-border)]`}
            >
              {paymentMethods.map(({ value, label, Icon }) => {
                const active = paymentMethod === value;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => onPaymentMethodChange(value)}
                    className={`h-11 rounded-lg text-sm font-bold flex items-center justify-center gap-1.5 transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] cursor-pointer ${active
                      ? 'bg-[var(--pos-card)] text-[#EA580C] shadow-xs ring-1 ring-orange-300 dark:ring-orange-700'
                      : 'text-[var(--pos-muted)] hover:text-[var(--pos-text)]'
                      }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Udhar customer picker + New customer mini-form (name + phone only) */}
          {paymentMethod === 'credit' && (
            <div className="pt-2 border-t border-[var(--pos-border)] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--pos-muted)]">
                  Udhar Customer <span className="text-[#DC2626]">*</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setShowNewCustomerForm((v) => !v);
                    setNewCustError('');
                  }}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#EA580C] hover:underline cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{showNewCustomerForm ? 'Cancel' : 'New Customer'}</span>
                </button>
              </div>

              {showNewCustomerForm ? (
                <div className="rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] p-3 space-y-2">
                  {newCustError && (
                    <p role="alert" className="text-xs font-semibold text-[#DC2626]">
                      {newCustError}
                    </p>
                  )}
                  <input
                    id="pos-new-customer-name"
                    type="text"
                    value={newCustName}
                    onChange={(e) => setNewCustName(e.target.value)}
                    placeholder="Customer name"
                    className="w-full h-10 px-3 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-card)] text-sm text-[var(--pos-text)]"
                  />
                  <input
                    id="pos-new-customer-phone"
                    type="tel"
                    value={newCustPhone}
                    onChange={(e) => setNewCustPhone(e.target.value)}
                    placeholder="Phone (e.g. 0300-1234567)"
                    className="w-full h-10 px-3 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-card)] text-sm text-[var(--pos-text)]"
                  />
                  <button
                    type="button"
                    disabled={creatingCust}
                    onClick={handleCreateCustomerSubmit}
                    className="w-full h-10 rounded-lg bg-[#EA580C] hover:bg-[#C2410C] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                  >
                    {creatingCust ? 'Saving...' : 'Save & Select Customer'}
                  </button>
                </div>
              ) : (
                <>
                  <div className="relative">
                    <Search
                      aria-hidden="true"
                      className="w-4 h-4 text-[var(--pos-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    />
                    <input
                      id="pos-customer-search"
                      type="text"
                      value={customerSearch}
                      onChange={(e) => setCustomerSearch(e.target.value)}
                      placeholder="Search customer by name or phone"
                      className="w-full h-10 pl-9 pr-3 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] text-sm text-[var(--pos-text)]"
                    />
                  </div>

                  {selectedCustomer && (
                    <div className="rounded-xl border border-orange-300 dark:border-orange-700 bg-orange-50 dark:bg-orange-950/30 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-[var(--pos-text)] truncate">
                          {selectedCustomer.name}
                        </p>
                        <p className="text-[var(--pos-muted)]">
                          {selectedCustomer.phone} · Balance: {formatPrice(selectedCustomer.balance || 0)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onSelectCustomer?.(null)}
                        className="text-[var(--pos-muted)] hover:text-[#DC2626] font-bold cursor-pointer"
                      >
                        Change
                      </button>
                    </div>
                  )}

                  {selectedCustomer && (() => {
                    const paidCheck = validatePaidNow(paidNow, paidNowMethod, total);
                    const advanceAmt = paidCheck.hasAdvance && paidCheck.amount > 0 && paidCheck.amount < total
                      ? paidCheck.amount
                      : 0;
                    const baqiUdhar = Math.max(0, Math.round((total - advanceAmt) * 100) / 100);
                    const balanceAfter = Math.round(((Number(selectedCustomer.balance) || 0) + baqiUdhar) * 100) / 100;
                    return (
                      <div className="rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] p-3 space-y-2.5 text-xs">
                        <div>
                          <label htmlFor="pos-paid-now" className="block font-semibold text-[var(--pos-muted)] mb-1">
                            Abhi kitne paise de raha hai? (optional)
                          </label>
                          <input
                            id="pos-paid-now"
                            type="number"
                            min="0"
                            step="0.01"
                            value={paidNow}
                            onChange={(e) => onPaidNowChange?.(e.target.value)}
                            placeholder="0 (leave blank for full Udhar)"
                            className="w-full h-10 px-3 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-card)] text-sm font-bold text-[var(--pos-text)]"
                          />
                        </div>

                        {String(paidNow ?? '').trim() !== '' && (
                          <div>
                            <span className="block font-semibold text-[var(--pos-muted)] mb-1">
                              Advance Payment Method
                            </span>
                            <div className="grid grid-cols-3 gap-1.5">
                              {BASE_PAYMENT_METHODS.map(({ value, label, Icon }) => (
                                <button
                                  key={value}
                                  type="button"
                                  onClick={() => onPaidNowMethodChange?.(value)}
                                  className={`h-9 rounded-lg text-xs font-bold flex items-center justify-center gap-1 border cursor-pointer ${
                                    paidNowMethod === value
                                      ? 'bg-[#0F172A] dark:bg-[#EA580C] text-white border-transparent'
                                      : 'bg-[var(--pos-card)] border-[var(--pos-border)] text-[var(--pos-text)]'
                                  }`}
                                >
                                  <Icon className="w-3.5 h-3.5" />
                                  <span>{label}</span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {paidCheck.error && (
                          <p role="alert" className="font-semibold text-[#DC2626] dark:text-red-400">
                            {paidCheck.error}
                          </p>
                        )}

                        <div className="pt-1.5 border-t border-[var(--pos-border)] space-y-1">
                          <div className="flex justify-between">
                            <span className="text-[var(--pos-muted)]">Baqi udhar (is order ka):</span>
                            <span className="font-bold text-[var(--pos-text)]" data-testid="cart-baqi-udhar">
                              {formatPrice(baqiUdhar)}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-[var(--pos-muted)]">Customer ka balance order ke baad:</span>
                            <span className="font-extrabold text-[#EA580C]" data-testid="cart-balance-after">
                              {formatPrice(balanceAfter)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {!selectedCustomer && (
                    <div className="max-h-40 overflow-y-auto divide-y divide-[var(--pos-border)] rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)]">
                      {customersLoading ? (
                        <p className="p-2.5 text-xs text-[var(--pos-muted)]">Loading customers...</p>
                      ) : filteredCustomers.length === 0 ? (
                        <p className="p-2.5 text-xs text-[var(--pos-muted)]">
                          No active customers found. Click &ldquo;New Customer&rdquo; to add one.
                        </p>
                      ) : (
                        filteredCustomers.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => onSelectCustomer?.(c)}
                            className="w-full px-3 py-2 text-left hover:bg-[var(--pos-card)] flex items-center justify-between gap-2 text-xs cursor-pointer"
                          >
                            <div className="min-w-0">
                              <p className="font-bold text-[var(--pos-text)] truncate">{c.name}</p>
                              <p className="text-[var(--pos-muted)]">{c.phone}</p>
                            </div>
                            <span className="shrink-0 font-bold text-[var(--pos-text)]">
                              {formatPrice(c.balance || 0)}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Cash tendered + quick buttons + change calculator */}
          {paymentMethod === 'cash' && (
            <div className="pt-2 border-t border-[var(--pos-border)] space-y-2.5">
              <div>
                <label
                  htmlFor="pos-cash-received"
                  className="block text-xs font-semibold text-[var(--pos-muted)] mb-1"
                >
                  Amount Received (Rs)
                </label>
                <input
                  id="pos-cash-received"
                  type="number"
                  min="0"
                  step="1"
                  value={cashReceived}
                  onChange={(e) => onCashReceivedChange(e.target.value)}
                  placeholder="Enter cash given"
                  className="w-full h-11 px-3.5 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] text-base font-bold text-[var(--pos-text)] placeholder:text-[var(--pos-muted)] focus:outline-none focus:ring-2 focus:ring-[#EA580C] focus:border-[#EA580C] focus:bg-[var(--pos-card)] transition duration-150"
                />
              </div>

              {isCashShort && (
                <p
                  role="alert"
                  className="text-[11px] font-semibold text-[#DC2626] dark:text-red-400"
                >
                  Amount received is less than total
                </p>
              )}

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={total <= 0}
                  onClick={() => onCashReceivedChange(String(total))}
                  className="h-11 px-3 rounded-xl border border-orange-200 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/40 text-xs font-bold text-[#EA580C] dark:text-orange-400 disabled:opacity-45 cursor-pointer transition duration-150 active:scale-[0.98]"
                >
                  Exact
                </button>
                {QUICK_CASH_AMOUNTS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => onCashReceivedChange(String(amt))}
                    className="h-11 px-3 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] hover:border-[#EA580C] text-xs font-bold text-[var(--pos-text)] cursor-pointer transition duration-150 active:scale-[0.98]"
                  >
                    {amt.toLocaleString('en-PK')}
                  </button>
                ))}
              </div>

              {hasCashInput && (
                <div
                  className={`rounded-xl p-3 flex items-center justify-between border ${changeAmount >= 0
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800'
                    : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800'
                    }`}
                >
                  <span
                    className={`text-xs font-bold uppercase tracking-wide ${changeAmount >= 0
                      ? 'text-[#16A34A] dark:text-emerald-300'
                      : 'text-[#D97706] dark:text-amber-300'
                      }`}
                  >
                    {changeAmount >= 0 ? 'Change to Return' : 'Short by'}
                  </span>
                  <span
                    className={`text-xl font-extrabold ${changeAmount >= 0
                      ? 'text-[#16A34A] dark:text-emerald-300'
                      : 'text-[#D97706] dark:text-amber-300'
                      }`}
                  >
                    {formatPrice(Math.abs(changeAmount))}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Sticky totals + Hold & Place Order footer */}
      <div className="border-t border-[var(--pos-border)] bg-[var(--pos-card)] p-4 space-y-2 shrink-0 shadow-[0_-4px_12px_rgba(15,23,42,0.05)]">
        {validationError && (
          <div
            role="alert"
            className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 px-3 py-2 text-xs font-semibold text-[#DC2626] dark:text-red-300"
          >
            {validationError}
          </div>
        )}

        <div className="flex items-center justify-between text-sm text-[var(--pos-muted)]">
          <span>Subtotal</span>
          <span className="font-semibold text-[var(--pos-text)]">
            {formatPrice(subtotal)}
          </span>
        </div>

        {taxAmount > 0 && (
          <div className="flex items-center justify-between text-sm text-[var(--pos-muted)]">
            <span>Tax ({taxPercent}%)</span>
            <span className="font-semibold text-[var(--pos-text)]">
              {formatPrice(taxAmount)}
            </span>
          </div>
        )}

        {serviceCharge > 0 && (
          <div className="flex items-center justify-between text-sm text-[var(--pos-muted)]">
            <span>Service Charge ({serviceChargePercent}%)</span>
            <span className="font-semibold text-[var(--pos-text)]">
              {formatPrice(serviceCharge)}
            </span>
          </div>
        )}

        {orderType === 'delivery' && deliveryCharge > 0 && (
          <div className="flex items-center justify-between text-sm text-[var(--pos-muted)]">
            <span>Delivery Charge</span>
            <span className="font-semibold text-[var(--pos-text)]">
              {formatPrice(deliveryCharge)}
            </span>
          </div>
        )}

        <div className="flex items-baseline justify-between pt-1.5 border-t border-[var(--pos-border)]">
          <span className="text-base font-bold text-[var(--pos-text)]">Total</span>
          <span className="text-2xl font-extrabold text-[#EA580C]">
            {formatPrice(total)}
          </span>
        </div>

        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="button"
            disabled={items.length === 0 || submitting}
            onClick={onHoldOrder}
            className="h-12 px-3.5 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-surface)] hover:border-[#D97706] disabled:opacity-45 disabled:cursor-not-allowed text-[var(--pos-text)] font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
            title="Put current cart on hold"
          >
            <PauseCircle className="w-4 h-4 text-[#D97706]" />
            <span>Hold</span>
          </button>

          <button
            type="button"
            disabled={!isOrderValid || submitting || isOffline}
            onClick={onPlaceOrder}
            className="flex-1 h-12 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed text-white font-bold text-base shadow-md shadow-orange-600/20 transition duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#EA580C] cursor-pointer"
          >
            {isOffline
              ? 'Offline'
              : submitting
                ? 'Placing...'
                : `Place Order · ${formatPrice(total)}`}
          </button>
        </div>

        <p className="text-[11px] text-[var(--pos-muted)] text-center">
          Preview only — server calculates final totals
        </p>
      </div>
    </div>
  );
}
