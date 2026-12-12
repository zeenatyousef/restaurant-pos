import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Maximize2,
  Minimize2,
  Moon,
  RotateCcw,
  ShoppingBag,
  Sun,
  TrendingUp,
  Undo2,
  Users,
  UtensilsCrossed,
  WifiOff,
  X,
} from 'lucide-react';
import { api, getLocalDateString } from '../../api';
import { ChangePasswordModal, ZReportCard } from '../../components';
import CartPanel from './components/CartPanel.jsx';
import { loadHeldOrders, saveHeldOrders } from './heldOrdersStorage.js';
import {
  clearActiveCart,
  loadActiveCart,
  reconcileActiveCartWithMenu,
  saveActiveCart,
} from './activeCartStorage.js';
import MenuScreen, { MenuSkeleton } from './components/MenuScreen.jsx';
import CashierCustomersModal from './components/CashierCustomersModal.jsx';
import OrderConfirmModal from './components/OrderConfirmModal.jsx';
import { computeOrderPreviewTotals, validatePaidNow } from './orderPricing.js';
import OrdersScreen from './components/OrdersScreen.jsx';
import SuccessModal from './components/SuccessModal.jsx';
import { useTheme } from './useTheme.js';

function formatPrice(amount) {
  return `Rs ${Number(amount).toLocaleString('en-PK')}`;
}

function formatClock(date) {
  return date.toLocaleString('en-PK', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getPrintStatusChip(status) {
  if (status === 'printed') {
    return 'bg-emerald-100 text-[#16A34A] border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800';
  }
  if (status === 'failed') {
    return 'bg-red-100 text-[#DC2626] border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800';
  }
  return 'bg-amber-100 text-[#D97706] border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800';
}

// OWNER: Rabia. Cashier screen (/pos).
export default function PosPage({ user, onLogout }) {
  const { isDark, toggleTheme } = useTheme();
  const [activeView, setActiveView] = useState('menu'); // 'menu' | 'orders'
  const [menu, setMenu] = useState(null);
  const [orderHistory, setOrderHistory] = useState([]);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const searchInputRef = useRef(null);

  const [cart, setCart] = useState([]);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const pendingSavedCartRef = useRef(loadActiveCart(user));

  // Held orders (restored from localStorage so a reload keeps them)
  const [restoredHoldState] = useState(() => loadHeldOrders(user));
  const [heldOrders, setHeldOrders] = useState(restoredHoldState.heldOrders);
  const [nextHoldNo, setNextHoldNo] = useState(restoredHoldState.nextHoldNo);

  useEffect(() => {
    saveHeldOrders(user, heldOrders, nextHoldNo);
  }, [heldOrders, nextHoldNo, user]);

  // Live clock & today's sales total in header
  const [now, setNow] = useState(() => new Date());
  const [todaySales, setTodaySales] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Shifts (open + close)
  const [openShiftModalOpen, setOpenShiftModalOpen] = useState(false);
  const [openShiftCash, setOpenShiftCash] = useState('');
  const [openShiftNotes, setOpenShiftNotes] = useState('');
  const [openShiftBusy, setOpenShiftBusy] = useState(false);

  const [closeShiftModalOpen, setCloseShiftModalOpen] = useState(false);
  const [closeShiftClosingCash, setCloseShiftClosingCash] = useState('');
  const [closeShiftNotes, setCloseShiftNotes] = useState('');
  const [closeShiftBusy, setCloseShiftBusy] = useState(false);
  const [closeShiftResult, setCloseShiftResult] = useState(null);
  const [closeShiftPreview, setCloseShiftPreview] = useState(null);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => { });
    } else {
      document.exitFullscreen?.().catch(() => { });
    }
  }, []);

  // Order details state
  const [orderType, setOrderType] = useState('dine_in');
  const [tableNo, setTableNo] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [selectedCustomerId, setSelectedCustomerId] = useState(null);
  const [paidNow, setPaidNow] = useState('');
  const [paidNowMethod, setPaidNowMethod] = useState('');
  const [customers, setCustomers] = useState([]);
  const [customersLoading, setCustomersLoading] = useState(false);
  const [customersModalOpen, setCustomersModalOpen] = useState(false);
  const [hasAnyCustomerBalance, setHasAnyCustomerBalance] = useState(false);
  const [cashReceived, setCashReceived] = useState('');
  const [validationError, setValidationError] = useState('');

  // Review & submission state
  const [reviewOpen, setReviewOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [placing, setPlacing] = useState(false);
  const placingRef = useRef(false);
  // The newest order owns the print bar & popup; older print checks must not overwrite it
  const latestOrderIdRef = useRef(null);
  const [orderSuccess, setOrderSuccess] = useState(null);
  const [printModal, setPrintModal] = useState(null);
  const [printingTargets, setPrintingTargets] = useState({});
  const printingTargetsRef = useRef({});
  const [reprinting, setReprinting] = useState(false);

  // Printing, toast (with 10s undo) & offline state
  const [failedJobs, setFailedJobs] = useState([]);
  const [reprintingKey, setReprintingKey] = useState(null);
  const [retryingJobId, setRetryingJobId] = useState(null);
  const [toast, setToast] = useState(null);
  const [undoBusy, setUndoBusy] = useState(false);
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  // Backend only lets admins cancel orders
  const isAdmin = api.getAuthUser()?.role === 'admin';
  const [billingRates, setBillingRates] = useState({
    allow_credit: false,
    auto_print: true,
    tax_percent: 0,
    service_charge_percent: 0,
    delivery_charge: 0,
  });

  const refreshPublicSettings = useCallback(async () => {
    if (typeof api.getPublicSettings !== 'function') return;
    try {
      const s = await api.getPublicSettings();
      setBillingRates({
        allow_credit: Boolean(s?.allow_credit),
        auto_print: s?.auto_print !== false,
        tax_percent: Number(s?.tax_percent) || 0,
        service_charge_percent: Number(s?.service_charge_percent) || 0,
        delivery_charge: Number(s?.delivery_charge) || 0,
      });
    } catch {
      // On any fetch error treat allow_credit as false and auto_print as true (safe)
      setBillingRates((prev) => ({ ...prev, allow_credit: false, auto_print: true }));
    }
  }, []);

  const refreshCustomers = useCallback(async () => {
    if (typeof api.getCustomers !== 'function') return;
    try {
      setCustomersLoading(true);
      const list = await api.getCustomers({ active: true });
      const activeList = Array.isArray(list) ? list : [];
      setCustomers(activeList);
      setHasAnyCustomerBalance(activeList.some((c) => Number(c.balance || 0) > 0));
    } catch {
      // ignore non-fatal customer list error
    } finally {
      setCustomersLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!billingRates.allow_credit && paymentMethod === 'credit') {
      setPaymentMethod('cash');
      setSelectedCustomerId(null);
      setPaidNow('');
      setPaidNowMethod('');
    }
  }, [billingRates.allow_credit, paymentMethod]);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const showToast = useCallback((type, message, undoOrder = null) => {
    setToast({
      id: Date.now(),
      type,
      message,
      undoOrder,
      undoSeconds: undoOrder ? 10 : null,
    });
  }, []);
  const handleOpenShift = useCallback(async () => {
    setOpenShiftBusy(true);
    try {
      const opening = openShiftCash === '' ? 0 : Number(openShiftCash);
      await api.openShift({ opening_cash: opening, notes: openShiftNotes || undefined });
      showToast('success', 'Shift opened');
      setOpenShiftModalOpen(false);
      setOpenShiftCash('');
      setOpenShiftNotes('');
    } catch (err) {
      showToast('error', err?.message || 'Could not open shift');
    } finally {
      setOpenShiftBusy(false);
    }
  }, [openShiftCash, openShiftNotes, showToast]);

  const handleCloseShift = useCallback(async () => {
    setCloseShiftBusy(true);
    try {
      const closing = closeShiftClosingCash === '' ? 0 : Number(closeShiftClosingCash);
      const data = await api.closeShift({
        closing_cash: closing,
        notes: closeShiftNotes || undefined,
      });
      setCloseShiftResult(data);
      showToast('success', `Shift closed. Variance: ${data?.summary?.variance ?? 0}`);
    } catch (err) {
      showToast('error', err?.message || 'Could not close shift');
    } finally {
      setCloseShiftBusy(false);
    }
  }, [closeShiftClosingCash, closeShiftNotes, showToast]);



  // Auto-dismiss standard toast after 4s, or count down 10s for Undo toast
  useEffect(() => {
    if (!toast) return;

    if (toast.undoOrder) {
      if (toast.undoSeconds <= 0) {
        setToast(null);
        return;
      }
      const timer = setTimeout(() => {
        setToast((prev) =>
          prev && prev.id === toast.id
            ? { ...prev, undoSeconds: prev.undoSeconds - 1 }
            : prev
        );
      }, 1000);
      return () => clearTimeout(timer);
    }

    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const refreshOrdersAndSales = useCallback(async () => {
    try {
      const today = getLocalDateString();
      const orders = await api.getOrders();
      const list = Array.isArray(orders) ? orders : [];
      setOrderHistory(list);
      const totalSales = list
        .filter((o) => o.order_date === today && o.status !== 'cancelled')
        .reduce((sum, o) => sum + Number(o.total || 0), 0);
      setTodaySales(totalSales);
    } catch {
      // Never block POS UI if summary fetch fails
    }
  }, []);

  const refreshFailedJobs = useCallback(async () => {
    try {
      const jobs = await api.getFailedPrintJobs();
      setFailedJobs(Array.isArray(jobs) ? jobs : []);
    } catch {
      // Never block POS UI if print-jobs polling fails
    }
  }, []);

  const loadMenu = useCallback(() => {
    setError('');
    setMenu(null);
    api
      .getMenu()
      .then((loadedMenu) => {
        setMenu(loadedMenu);
        const saved = pendingSavedCartRef.current;
        if (saved) {
          pendingSavedCartRef.current = null;
          const restored = reconcileActiveCartWithMenu(saved, loadedMenu);
          if (restored.items.length > 0) {
            setCart(restored.items);
            setOrderType(restored.orderType);
            setTableNo(restored.tableNo);
            setCustomerName(restored.customerName);
            setCustomerPhone(restored.customerPhone);
            setDeliveryAddress(restored.deliveryAddress);
            setPaymentMethod(restored.paymentMethod);
            setSelectedCustomerId(restored.customerId ?? null);
            setPaidNow(restored.paidNow || '');
            setPaidNowMethod(restored.paidNowMethod || '');
          } else {
            clearActiveCart(user);
          }
          if (restored.droppedCount > 0) {
            showToast(
              'info',
              `${restored.droppedCount} unavailable item${restored.droppedCount === 1 ? '' : 's'} removed from restored cart.`
            );
          }
        }
      })
      .catch((err) => {
        pendingSavedCartRef.current = null;
        setError(err.message || 'Failed to load menu');
      });
  }, [showToast, user]);

  useEffect(() => {
    loadMenu();
    refreshFailedJobs();
    refreshOrdersAndSales();
    refreshPublicSettings();
    if (paymentMethod === 'credit') {
      refreshCustomers();
    }
    refreshPublicSettings();
    refreshCustomers();
  }, [loadMenu, refreshFailedJobs, refreshOrdersAndSales, refreshPublicSettings, refreshCustomers]);

  useEffect(() => {
    const handleFocus = () => {
      refreshPublicSettings();
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [refreshPublicSettings]);

  useEffect(() => {
    if (!mobileCartOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setMobileCartOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileCartOpen]);

  // Poll newly placed order once if any print job is still pending
  useEffect(() => {
    if (!orderSuccess) return;
    const jobs = orderSuccess.print_jobs || [];
    const hasPending = jobs.some(
      (j) => j.status === 'pending' || j.status === 'printing'
    );
    if (!hasPending) return;

    const timer = setTimeout(async () => {
      try {
        const refreshed = await api.getOrder(orderSuccess.id);
        setOrderSuccess((prev) =>
          prev && prev.id === refreshed.id ? refreshed : prev
        );
      } catch {
        // ignore
      }
      refreshFailedJobs();
    }, 850);

    return () => clearTimeout(timer);
  }, [orderSuccess, refreshFailedJobs]);

  const addOrIncrementLine = useCallback((newLine) => {
    setValidationError('');
    setCart((prev) => {
      const existing = prev.find((line) => line.key === newLine.key);
      if (existing) {
        return prev.map((line) =>
          line.key === newLine.key
            ? {
              ...line,
              qty: line.qty + (newLine.qty || 1),
              notes: newLine.notes || line.notes,
            }
            : line
        );
      }
      return [...prev, newLine];
    });
  }, []);

  const handleSelectVariant = useCallback(
    (item, variant) => {
      addOrIncrementLine({
        key: `variant:${variant.id}`,
        type: 'variant',
        variant_id: variant.id,
        deal_id: null,
        name_en: item.name_en,
        name_ur: item.name_ur,
        variant_name: variant.variant_name,
        unit_price: Number(variant.price),
        qty: 1,
        notes: '',
      });
    },
    [addOrIncrementLine]
  );

  const handleSelectDeal = useCallback(
    (deal) => {
      addOrIncrementLine({
        key: `deal:${deal.id}`,
        type: 'deal',
        variant_id: null,
        deal_id: deal.id,
        name_en: deal.name,
        name_ur: deal.name_ur,
        variant_name: null,
        unit_price: Number(deal.price),
        qty: 1,
        notes: '',
      });
    },
    [addOrIncrementLine]
  );

  const handleIncrement = useCallback((key) => {
    setCart((prev) =>
      prev.map((line) =>
        line.key === key ? { ...line, qty: line.qty + 1 } : line
      )
    );
  }, []);

  const handleDecrement = useCallback((key) => {
    setCart((prev) =>
      prev
        .map((line) =>
          line.key === key ? { ...line, qty: line.qty - 1 } : line
        )
        .filter((line) => line.qty > 0)
    );
  }, []);

  const handleRemove = useCallback((key) => {
    setCart((prev) => prev.filter((line) => line.key !== key));
  }, []);

  const handleUpdateNotes = useCallback((key, notes) => {
    setCart((prev) =>
      prev.map((line) => (line.key === key ? { ...line, notes } : line))
    );
  }, []);

  const resetOrderForm = useCallback(() => {
    clearActiveCart(user);
    setCart([]);
    setTableNo('');
    setCustomerPhone('');
    setCustomerName('');
    setDeliveryAddress('');
    setSelectedCustomerId(null);
    setPaidNow('');
    setPaidNowMethod('');
    setCashReceived('');
    setValidationError('');
  }, [user]);

  const handleClearCart = useCallback(() => {
    clearActiveCart(user);
    setCart([]);
    setPaidNow('');
    setPaidNowMethod('');
    setCashReceived('');
    setValidationError('');
  }, [user]);

  const handleOrderTypeChange = useCallback((nextType) => {
    if (nextType === 'delivery' && orderType !== 'delivery') {
      setPaymentMethod('online');
    }
    setOrderType(nextType);
    setValidationError('');
  }, [orderType]);

  // Hold / Restore / Discard orders
  const handleHoldOrder = useCallback(() => {
    if (cart.length === 0) return;

    const label =
      orderType === 'dine_in' && tableNo.trim()
        ? `Table ${tableNo.trim()}`
        : orderType === 'dine_in'
          ? `Hold #${nextHoldNo}`
          : orderType === 'takeaway'
            ? `Takeaway #${nextHoldNo}`
            : `Delivery #${nextHoldNo}`;

    const snapshot = {
      id: Date.now(),
      label,
      items: cart.map((line) => ({ ...line })),
      orderType,
      tableNo,
      customerPhone,
      customerName,
      deliveryAddress,
      paymentMethod,
      cashReceived,
    };

    setHeldOrders((prev) => [...prev, snapshot]);
    setNextHoldNo((n) => n + 1);
    resetOrderForm();
    setMobileCartOpen(false);
    showToast('success', `Order placed on hold (${label})`);
  }, [
    cart,
    cashReceived,
    customerPhone,
    customerName,
    deliveryAddress,
    nextHoldNo,
    orderType,
    paymentMethod,
    resetOrderForm,
    showToast,
    tableNo,
  ]);

  const handleRestoreHeldOrder = useCallback(
    (heldId) => {
      const target = heldOrders.find((h) => h.id === heldId);
      if (!target) return;

      setHeldOrders((prev) => {
        const remaining = prev.filter((h) => h.id !== heldId);
        if (cart.length > 0) {
          const swapLabel =
            orderType === 'dine_in' && tableNo.trim()
              ? `Table ${tableNo.trim()}`
              : `Hold #${nextHoldNo}`;
          remaining.push({
            id: Date.now(),
            label: swapLabel,
            items: cart.map((line) => ({ ...line })),
            orderType,
            tableNo,
            customerPhone,
            customerName,
            deliveryAddress,
            paymentMethod,
            cashReceived,
          });
          setNextHoldNo((n) => n + 1);
        }
        return remaining;
      });

      setCart(target.items.map((line) => ({ ...line })));
      setOrderType(target.orderType);
      setTableNo(target.tableNo);
      setCustomerPhone(target.customerPhone);
      setCustomerName(target.customerName || '');
      setDeliveryAddress(target.deliveryAddress);
      setPaymentMethod(target.paymentMethod);
      setCashReceived(target.cashReceived);
      setValidationError('');
      showToast('success', `Restored ${target.label}`);
    },
    [
      cart,
      cashReceived,
      customerPhone,
      deliveryAddress,
      heldOrders,
      nextHoldNo,
      orderType,
      customerName,
      paymentMethod,
      showToast,
      tableNo,
    ]
  );

  const handleDiscardHeldOrder = useCallback((heldId) => {
    setHeldOrders((prev) => prev.filter((h) => h.id !== heldId));
  }, []);

  useEffect(() => {
    if (pendingSavedCartRef.current) return;
    saveActiveCart(user, {
      items: cart,
      orderType,
      tableNo,
      customerId: selectedCustomerId,
      paidNow,
      paidNowMethod,
      customerName,
      customerPhone,
      deliveryAddress,
      paymentMethod,
    });
  }, [cart, orderType, tableNo, selectedCustomerId, paidNow, paidNowMethod, customerName, customerPhone, deliveryAddress, paymentMethod, user]);

  const handleLogoutClick = useCallback(() => {
    clearActiveCart(user);
    onLogout();
  }, [user, onLogout]);

  // Repeat order: copy items from past order into current cart
  const handleRepeatOrder = useCallback(
    (pastOrder) => {
      if (!menu || !pastOrder?.items?.length) {
        showToast('error', 'No items found in this order to repeat');
        return;
      }

      const variantsById = new Map();
      const variantsByName = new Map();
      for (const cat of menu.categories) {
        for (const item of cat.items) {
          for (const variant of item.variants) {
            const entry = { item, variant };
            variantsById.set(variant.id, entry);
            variantsByName.set(
              `${item.name_en.toLowerCase()}::${variant.variant_name.toLowerCase()}`,
              entry
            );
          }
        }
      }

      const dealsById = new Map();
      const dealsByName = new Map();
      for (const deal of menu.deals) {
        dealsById.set(deal.id, deal);
        dealsByName.set(deal.name.toLowerCase(), deal);
      }

      let copiedCount = 0;
      let skippedCount = 0;

      for (const line of pastOrder.items) {
        const qty = Math.max(1, Number(line.qty) || 1);
        const notes = line.notes || '';

        if (line.deal_id || (!line.variant_id && line.item_name)) {
          const deal =
            (line.deal_id ? dealsById.get(line.deal_id) : null) ||
            dealsByName.get((line.item_name || '').toLowerCase());
          if (deal && deal.is_available !== false) {
            addOrIncrementLine({
              key: `deal:${deal.id}`,
              type: 'deal',
              variant_id: null,
              deal_id: deal.id,
              name_en: deal.name,
              name_ur: deal.name_ur,
              variant_name: null,
              unit_price: Number(deal.price),
              qty,
              notes,
            });
            copiedCount += qty;
            continue;
          }
        }

        const matched =
          (line.variant_id ? variantsById.get(line.variant_id) : null) ||
          variantsByName.get(
            `${(line.item_name || '').toLowerCase()}::${(
              line.variant_name || ''
            ).toLowerCase()}`
          );

        if (
          matched &&
          matched.item.is_available !== false &&
          matched.variant.is_available !== false
        ) {
          addOrIncrementLine({
            key: `variant:${matched.variant.id}`,
            type: 'variant',
            variant_id: matched.variant.id,
            deal_id: null,
            name_en: matched.item.name_en,
            name_ur: matched.item.name_ur,
            variant_name: matched.variant.variant_name,
            unit_price: Number(matched.variant.price),
            qty,
            notes,
          });
          copiedCount += qty;
        } else {
          skippedCount += 1;
        }
      }

      if (copiedCount === 0) {
        showToast('error', 'Items from this order are currently unavailable');
        return;
      }

      setActiveView('menu');
      const msg =
        skippedCount > 0
          ? `Added ${copiedCount} items from Order #${pastOrder.order_no} (${skippedCount} unavailable skipped)`
          : `Added ${copiedCount} items from Order #${pastOrder.order_no} to cart`;
      showToast('success', msg);
    },
    [addOrIncrementLine, menu, showToast]
  );

  const subtotal = useMemo(
    () => cart.reduce((sum, line) => sum + line.unit_price * line.qty, 0),
    [cart]
  );

  const pricing = useMemo(
    () =>
      computeOrderPreviewTotals({
        subtotal,
        orderType,
        taxPercent: billingRates.tax_percent,
        serviceChargePercent: billingRates.service_charge_percent,
        deliveryChargeRate: billingRates.delivery_charge,
      }),
    [billingRates, orderType, subtotal]
  );

  const total = pricing.total;

  const totalQty = useMemo(
    () => cart.reduce((sum, line) => sum + line.qty, 0),
    [cart]
  );

  const isOrderValid = useMemo(() => {
    if (cart.length === 0) return false;
    if (orderType === 'dine_in' && !tableNo.trim()) return false;
    if (
      orderType === 'delivery' &&
      (!customerPhone.trim() || !deliveryAddress.trim())
    ) {
      return false;
    }
    if (paymentMethod === 'credit') {
      if (!selectedCustomerId) return false;
      const paidCheck = validatePaidNow(paidNow, paidNowMethod, total);
      if (!paidCheck.valid) return false;
    }
    return true;
  }, [cart.length, customerPhone, deliveryAddress, orderType, paidNow, paidNowMethod, paymentMethod, selectedCustomerId, tableNo, total]);

  const validateBeforeReview = useCallback(() => {
    setValidationError('');

    if (isOffline) {
      setValidationError('You are offline. Reconnect before placing an order.');
      return false;
    }
    if (cart.length === 0) {
      setValidationError('Cart is empty. Add at least one item or deal.');
      return false;
    }
    if (orderType === 'dine_in' && !tableNo.trim()) {
      setValidationError('Table number is required for dine-in orders.');
      return false;
    }
    if (
      paymentMethod === 'cash' &&
      cashReceived !== '' &&
      Number.isFinite(Number(cashReceived)) &&
      Number(cashReceived) < total
    ) {
      setValidationError('Amount received is less than total');
      return false;
    }
    if (orderType === 'delivery') {
      if (!customerPhone.trim()) {
        setValidationError('Customer phone is required for delivery orders.');
        return false;
      }
      if (!deliveryAddress.trim()) {
        setValidationError('Delivery address is required for delivery orders.');
        return false;
      }
    }
    if (paymentMethod === 'credit') {
      if (!selectedCustomerId) {
        setValidationError('Please select a customer for Udhar order.');
        return false;
      }
      const paidCheck = validatePaidNow(paidNow, paidNowMethod, total);
      if (!paidCheck.valid) {
        setValidationError(paidCheck.error);
        return false;
      }
    }
    return true;
  }, [
    cart.length,
    cashReceived,
    customerPhone,
    deliveryAddress,
    isOffline,
    orderType,
    paidNow,
    paidNowMethod,
    paymentMethod,
    selectedCustomerId,
    tableNo,
    total,
  ]);

  const handleStartOrderReview = useCallback(() => {
    if (!validateBeforeReview()) return;
    setReviewOpen(true);
  }, [validateBeforeReview]);

  // Poll GET /api/orders/:id until both slips settle (printed / failed)
  const waitForPrintJobs = useCallback(
    async (orderId, attempts = 12, delay = 800) => {
      let latest = null;
      for (let attempt = 0; attempt < attempts; attempt += 1) {
        try {
          latest = await api.getOrder(orderId);
        } catch {
          return latest;
        }
        const jobs = latest?.print_jobs || [];
        const stillPrinting = jobs.some(
          (job) => job.status === 'pending' || job.status === 'printing'
        );
        if (jobs.length === 0 || !stillPrinting) return latest;
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
      return latest;
    },
    []
  );

  const handleModalReprint = useCallback(async () => {
    if (!printModal || reprinting) return;
    const { orderId, orderNumber, failedJobs } = printModal;

    try {
      setReprinting(true);
      for (const job of failedJobs) {
        await api.retryPrintJob(job.id);
      }

      const checked = await waitForPrintJobs(orderId, 8, 700);
      // A newer order took over the popup while this reprint was running
      if (latestOrderIdRef.current !== orderId) return;
      if (checked) setOrderSuccess(checked);

      const jobs = checked?.print_jobs || [];
      const stillFailed = jobs.filter((job) => job.status === 'failed');
      const allPrinted =
        jobs.length > 0 && jobs.every((job) => job.status === 'printed');

      if (allPrinted) {
        setPrintModal({
          orderId,
          orderNumber,
          status: 'success',
          failedJobs: [],
        });
      } else if (stillFailed.length > 0) {
        setPrintModal({
          orderId,
          orderNumber,
          status: 'print_failed',
          failedJobs: stillFailed,
        });
        showToast('error', `Order #${orderNumber} still failed to print`);
      } else {
        setPrintModal({
          orderId,
          orderNumber,
          status: 'printing',
          failedJobs: [],
        });
      }
    } catch (err) {
      showToast('error', err.message || 'Reprint failed');
    } finally {
      setReprinting(false);
      refreshFailedJobs();
    }
  }, [printModal, refreshFailedJobs, reprinting, showToast, waitForPrintJobs]);

  const handleConfirmPlaceOrder = async () => {
    if (placingRef.current) return;
    if (!validateBeforeReview()) return;

    const paidCheck =
      paymentMethod === 'credit'
        ? validatePaidNow(paidNow, paidNowMethod, total)
        : { valid: true, hasAdvance: false, amount: 0 };

    const payload = {
      order_type: orderType,
      table_no: orderType === 'dine_in' ? tableNo.trim() : null,
      ...(orderType === 'delivery'
        ? {
          customer_name: customerName.trim() || null,
          customer_phone: customerPhone.trim(),
          delivery_address: deliveryAddress.trim(),
        }
        : {}),
      discount: 0,
      payment_method: paymentMethod,
      ...(paymentMethod === 'credit' && selectedCustomerId
        ? { customer_id: selectedCustomerId }
        : {}),
      ...(paymentMethod === 'credit' && paidCheck.hasAdvance && paidCheck.valid
        ? { paid_now: paidCheck.amount, paid_now_method: paidNowMethod }
        : {}),
      ...(paymentMethod === 'cash' && cashReceived !== '' && Number.isFinite(Number(cashReceived))
        ? { amount_received: Number(cashReceived) }
        : {}),
      items: cart.map((line) => ({
        ...(line.type === 'deal'
          ? { deal_id: line.deal_id }
          : { variant_id: line.variant_id }),
        qty: line.qty,
        notes: line.notes.trim() || null,
      })),
    };

    placingRef.current = true;
    setPlacing(true);
    let created;
    try {
      created = await api.createOrder(payload);
    } catch (err) {
      const msg = err.message || 'Failed to place order';
      setReviewOpen(false);
      setValidationError(msg);
      showToast('error', msg);
      if (msg.toLowerCase().includes('udhar')) {
        refreshPublicSettings();
      }
      placingRef.current = false;
      setPlacing(false);
      return;
    }

    placingRef.current = false;
    setPlacing(false);

    latestOrderIdRef.current = created.id;

    // The order is saved now: clear the cart even if a slip fails to print
    setReviewOpen(false);
    setMobileCartOpen(false);
    setOrderSuccess(created);
    // Drop a previous order's slip warning so it cannot be mistaken for this one
    setPrintModal(null);
    resetOrderForm();

    // Only admins get the toast: it carries the Undo action. For cashiers the
    // popup plus the live print bar already say the order was placed.
    if (isAdmin) {
      showToast(
        'success',
        `Order #${created.order_no} (Serial #${created.serial_no ?? created.id}) placed (${formatPrice(created.total)})`,
        {
          id: created.id,
          order_no: created.order_no,
          serial_no: created.serial_no,
          total: created.total,
        }
      );
    }

    refreshFailedJobs();
    refreshOrdersAndSales();
    refreshPublicSettings();
    if (paymentMethod === 'credit') {
      refreshCustomers();
    }

    const isManualPrint = created.printing === 'manual' || !billingRates.auto_print;
    if (isManualPrint) {
      setPrintingTargets({});
      printingTargetsRef.current = {};
      setPrintModal({
        orderId: created.id,
        orderNumber: created.order_no,
        status: 'manual',
        orderSummary: created,
        printStatus: created.print_status || { receipt: 'not_printed', kitchen: 'not_printed' },
        printJobs: created.print_jobs || [],
        failedJobs: [],
      });
      return;
    }

    // Read the order back to see how the receipt and kitchen slip printed
    try {
      const checked = await waitForPrintJobs(created.id);
      // A newer order was placed while this check was polling: ignore the result
      if (latestOrderIdRef.current !== created.id) return;
      if (checked) {
        setOrderSuccess(checked);
        const jobs = checked.print_jobs || [];
        const failedPrintJobs = jobs.filter((job) => job.status === 'failed');
        const orderNumber = checked.order_no ?? created.order_no;
        const everythingPrinted =
          jobs.length > 0 && jobs.every((job) => job.status === 'printed');

        if (failedPrintJobs.length > 0) {
          setPrintModal({
            orderId: checked.id,
            orderNumber,
            status: 'print_failed',
            failedJobs: failedPrintJobs,
          });
        } else if (everythingPrinted) {
          setPrintModal({
            orderId: checked.id,
            orderNumber,
            status: 'success',
            failedJobs: [],
          });
        } else {
          // Slips still pending: the cashier still gets an answer
          setPrintModal({
            orderId: checked.id,
            orderNumber,
            status: 'printing',
            failedJobs: [],
          });
        }
      }
      refreshFailedJobs();
    } catch {
      // The order is already saved; a failed print check must not lose it
    }
  };

  const handleUndoOrder = async () => {
    if (!toast?.undoOrder || undoBusy) return;
    const { id, order_no } = toast.undoOrder;

    if (!isAdmin) {
      showToast('error', 'Only admin can cancel orders');
      return;
    }

    try {
      setUndoBusy(true);
      const cancelled = await api.updateOrderStatus(id, 'cancelled');
      if (orderSuccess && Number(orderSuccess.id) === Number(id)) {
        setOrderSuccess(null);
      }
      refreshOrdersAndSales();
      if (cancelled?.refund_warning) {
        showToast('warning', cancelled.refund_warning);
      } else {
        showToast('success', `Order #${order_no} cancelled (undone)`);
      }
    } catch (err) {
      showToast('error', err.message || 'Could not undo order');
    } finally {
      setUndoBusy(false);
    }
  };

  // Desktop keyboard shortcuts: '/' focuses search, 'Esc' clears search, 'Ctrl+Enter' opens review
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (reviewOpen || mobileCartOpen || changePasswordOpen) return;

      const target = e.target;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === '/' && !isTyping && activeView === 'menu') {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (e.key === 'Escape' && activeView === 'menu' && search) {
        e.preventDefault();
        setSearch('');
        return;
      }

      if (
        (e.ctrlKey || e.metaKey) &&
        e.key === 'Enter' &&
        activeView === 'menu' &&
        isOrderValid &&
        !isOffline &&
        !placing
      ) {
        e.preventDefault();
        handleStartOrderReview();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeView,
    changePasswordOpen,
    handleStartOrderReview,
    isOffline,
    isOrderValid,
    mobileCartOpen,
    reviewOpen,
    search,
    placing,
  ]);

  const handleManualPrintTarget = useCallback(
    async (target) => {
      if (!printModal?.orderId) return;
      if (printingTargetsRef.current[target]) return;

      const orderId = printModal.orderId;
      printingTargetsRef.current = { ...printingTargetsRef.current, [target]: true };
      setPrintingTargets((prev) => ({ ...prev, [target]: true }));

      try {
        const res = await api.printOrder(orderId, target);
        if (res?.message === 'already queued') {
          showToast('info', `${target === 'receipt' ? 'Receipt' : 'Kitchen ticket'} already queued`);
        }
        setPrintModal((prev) =>
          prev && prev.orderId === orderId
            ? {
                ...prev,
                printStatus: {
                  ...(prev.printStatus || {}),
                  [target]: 'queued',
                },
              }
            : prev
        );
      } catch (err) {
        showToast('error', err?.message || `Failed to print ${target}`);
        printingTargetsRef.current = { ...printingTargetsRef.current, [target]: false };
        setPrintingTargets((prev) => ({ ...prev, [target]: false }));
        return;
      }

      printingTargetsRef.current = { ...printingTargetsRef.current, [target]: false };
      setPrintingTargets((prev) => ({ ...prev, [target]: false }));

      // Poll GET /orders/:id every ~1.5s up to ~20s until target settles
      for (let attempt = 0; attempt < 13; attempt += 1) {
        await new Promise((r) => setTimeout(r, 1500));
        if (latestOrderIdRef.current !== orderId) break;
        try {
          const refreshed = await api.getOrder(orderId);
          if (!refreshed) break;
          setOrderSuccess((prev) => (prev && prev.id === refreshed.id ? refreshed : prev));
          const nextStatus = refreshed.print_status || {};
          setPrintModal((prev) =>
            prev && prev.orderId === orderId
              ? {
                  ...prev,
                  printStatus: nextStatus,
                  printJobs: refreshed.print_jobs || [],
                }
              : prev
          );
          const settled = nextStatus[target] === 'printed' || nextStatus[target] === 'failed';
          if (settled) break;
        } catch {
          break;
        }
      }
      refreshFailedJobs();
    },
    [printModal?.orderId, refreshFailedJobs, showToast]
  );

  const handleReprint = useCallback(
    async (orderId, orderNo, printerOrTarget) => {
      const target = printerOrTarget === 'cashier' ? 'receipt' : printerOrTarget;
      const key = `${orderId}:${target}`;
      const label = target === 'receipt' ? 'Receipt' : 'Kitchen ticket';
      try {
        setReprintingKey(key);
        const res = await api.printOrder(orderId, target);
        if (res?.message === 'already queued') {
          showToast('info', `${label} for Order #${orderNo} is already queued`);
        } else {
          showToast('success', `${label} queued for Order #${orderNo}`);
        }
        if (orderSuccess && Number(orderSuccess.id) === Number(orderId)) {
          api.getOrder(orderId).then(setOrderSuccess).catch(() => {});
        }
        refreshOrdersAndSales();
      } catch (err) {
        showToast(
          'error',
          `Order #${orderNo} ${label.toLowerCase()} failed: ${err.message || 'Printer error'}`
        );
      } finally {
        setReprintingKey(null);
        refreshFailedJobs();
      }
    },
    [orderSuccess, refreshFailedJobs, refreshOrdersAndSales, showToast]
  );

  const handleRetryPrintJob = useCallback(
    async (jobId) => {
      try {
        setRetryingJobId(jobId);
        const retried = await api.retryPrintJob(jobId);
        showToast(
          'success',
          `Print succeeded for Order #${retried.order_no ?? retried.order_id} (${retried.printer})`
        );
        if (orderSuccess && Number(orderSuccess.id) === Number(retried.order_id)) {
          api
            .getOrder(orderSuccess.id)
            .then(setOrderSuccess)
            .catch(() => { });
        }
      } catch (err) {
        showToast('error', `Retry failed: ${err.message || 'Printer error'}`);
      } finally {
        setRetryingJobId(null);
        refreshFailedJobs();
      }
    },
    [orderSuccess, refreshFailedJobs, showToast]
  );

  const handleCreateCustomerFromCart = useCallback(
    async ({ name, phone }) => {
      const created = await api.createCustomer({ name, phone });
      await refreshCustomers();
      return created;
    },
    [refreshCustomers]
  );

  const selectedCreditCustomer =
    customers.find((c) => Number(c.id) === Number(selectedCustomerId)) || null;

  const cartPanelProps = {
    items: cart,
    subtotal,
    taxPercent: pricing.taxPercent,
    taxAmount: pricing.taxAmount,
    serviceChargePercent: pricing.serviceChargePercent,
    serviceCharge: pricing.serviceCharge,
    deliveryCharge: pricing.deliveryCharge,
    total,
    orderType,
    onOrderTypeChange: handleOrderTypeChange,
    tableNo,
    onTableNoChange: (val) => {
      setTableNo(val);
      setValidationError('');
    },
    customerPhone,
    onCustomerPhoneChange: (val) => {
      setCustomerPhone(val);
      setValidationError('');
    },
    customerName,
    onCustomerNameChange: (val) => {
      setCustomerName(val);
      setValidationError('');
    },
    deliveryAddress,
    onDeliveryAddressChange: (val) => {
      setDeliveryAddress(val);
      setValidationError('');
    },
    paymentMethod,
    onPaymentMethodChange: (val) => {
      setPaymentMethod(val);
      if (val !== 'credit') {
        setSelectedCustomerId(null);
        setPaidNow('');
        setPaidNowMethod('');
      }
      setValidationError('');
    },
    allowCredit: billingRates.allow_credit,
    customers,
    customersLoading,
    selectedCustomerId,
    onSelectCustomer: (cust) => {
      setSelectedCustomerId(cust ? cust.id : null);
      setPaidNow('');
      setPaidNowMethod('');
      setValidationError('');
    },
    onCreateCustomer: handleCreateCustomerFromCart,
    paidNow,
    onPaidNowChange: (val) => {
      setPaidNow(val);
      if (String(val ?? '').trim() === '') setPaidNowMethod('');
      setValidationError('');
    },
    paidNowMethod,
    onPaidNowMethodChange: (m) => {
      setPaidNowMethod(m);
      setValidationError('');
    },
    cashReceived,
    onCashReceivedChange: setCashReceived,
    heldOrders,
    onHoldOrder: handleHoldOrder,
    onRestoreHeldOrder: handleRestoreHeldOrder,
    onDiscardHeldOrder: handleDiscardHeldOrder,
    validationError,
    isOrderValid,
    submitting: placing,
    isOffline,
    onPlaceOrder: handleStartOrderReview,
    onIncrement: handleIncrement,
    onDecrement: handleDecrement,
    onRemove: handleRemove,
    onUpdateNotes: handleUpdateNotes,
    onClear: handleClearCart,
  };

  const successSlipStatuses = useMemo(() => {
    if (!orderSuccess?.print_jobs) return [];
    const map = new Map();
    for (const job of orderSuccess.print_jobs) {
      if (!map.has(job.printer)) map.set(job.printer, job);
    }
    return ['cashier', 'kitchen']
      .map((printer) => map.get(printer))
      .filter(Boolean);
  }, [orderSuccess]);

  const hasSuccessPrintFailure = successSlipStatuses.some(
    (j) => j.status === 'failed'
  );


  return (
    <div className="min-h-screen md:h-screen md:overflow-hidden overflow-x-hidden flex flex-col bg-[var(--pos-bg)] text-[var(--pos-text)] transition-colors duration-150">
      {/* Dark Slate Header (#0F172A) */}
      <header className="bg-[#0F172A] text-white px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shrink-0 border-b border-slate-800">
        <div className="flex items-center gap-3 sm:gap-4 flex-wrap">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#EA580C] text-white flex items-center justify-center text-sm font-extrabold shadow-sm">
              KD
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold leading-tight tracking-tight">
                Khan Dera POS
              </h1>
              <p className="text-[11px] text-slate-400 flex items-center gap-1">
                <Clock className="w-3 h-3 shrink-0" />
                <span>{formatClock(now)}</span>
              </p>
            </div>
          </div>

          <nav className="flex items-center gap-1 bg-slate-800/90 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveView('menu')}
              className={`h-11 px-3.5 rounded-lg text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] cursor-pointer ${activeView === 'menu'
                ? 'bg-[#EA580C] text-white shadow-xs'
                : 'text-slate-300 hover:text-white'
                }`}
            >
              <UtensilsCrossed className="w-4 h-4 shrink-0" />
              <span>Menu</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveView('orders')}
              className={`h-11 px-3.5 rounded-lg text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] cursor-pointer ${activeView === 'orders'
                ? 'bg-[#EA580C] text-white shadow-xs'
                : 'text-slate-300 hover:text-white'
                }`}
            >
              <ClipboardList className="w-4 h-4 shrink-0" />
              <span>Today&apos;s Orders</span>
            </button>
          </nav>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="hidden lg:flex items-center gap-1.5 bg-slate-800/90 border border-slate-700 px-3 h-11 rounded-xl text-xs font-semibold">
            <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="text-slate-400">Today:</span>
            <span className="text-white font-bold">{formatPrice(todaySales)}</span>
          </div>

          {failedJobs.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveView('orders')}
              className="min-h-[44px] text-xs sm:text-sm bg-[#DC2626] hover:bg-red-700 text-white px-3.5 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer animate-pulse shadow-sm transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              title="View and retry failed print jobs"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Failed Prints ({failedJobs.length})</span>
            </button>
          )}

          {(billingRates.allow_credit || hasAnyCustomerBalance) && (
            <button
              type="button"
              onClick={() => setCustomersModalOpen(true)}
              className="min-h-[44px] text-xs sm:text-sm bg-slate-700 hover:bg-slate-600 text-white px-3.5 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer shadow-sm transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
              title="Udhar customers & wapsi"
            >
              <Users className="w-4 h-4 shrink-0" />
              <span>Customers</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => { setOpenShiftModalOpen(true); }}
            className="min-h-[44px] text-xs sm:text-sm bg-slate-700 hover:bg-slate-600 text-white px-3.5 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer shadow-sm transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
            title="Open a new shift with opening float"
          >
            <span>Open Shift</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setCloseShiftResult(null);
              setCloseShiftPreview(null);
              setCloseShiftModalOpen(true);
              api.getShiftPreview().then(setCloseShiftPreview).catch(() => { });
            }}
            className="min-h-[44px] text-xs sm:text-sm bg-slate-700 hover:bg-slate-600 text-white px-3.5 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer shadow-sm transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
            title="Close shift and print Z-report"
          >
            <span>Close Shift</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="w-11 h-11 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] cursor-pointer"
          >
            {isDark ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen terminal mode'}
            className="hidden sm:flex w-11 h-11 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 items-center justify-center transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
          </button>

          {user && (
            <div className="flex items-center gap-2 pl-2 border-l border-slate-700">
              {user.role === 'admin' && (
                <Link
                  to="/admin"
                  aria-label="Admin panel"
                  title="Admin panel"
                  className="h-11 w-11 sm:w-auto sm:px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs sm:text-sm font-semibold text-slate-200 hover:text-white flex items-center justify-center gap-1.5 transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
                >
                  <LayoutDashboard className="w-4 h-4 shrink-0 text-orange-400" />
                  <span className="hidden sm:inline">Admin panel</span>
                </Link>
              )}
              <div className="text-right leading-tight">
                <p className="text-xs sm:text-sm font-semibold text-white">
                  {user.name || user.username}
                </p>
                <p className="text-[11px] uppercase tracking-wider text-orange-400 font-bold">
                  {user.role}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setChangePasswordOpen(true)}
                title="Change my password"
                aria-label="Change my password"
                className="w-11 h-11 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] cursor-pointer"
              >
                <KeyRound className="w-4 h-4 shrink-0" />
              </button>
              <button
                type="button"
                onClick={handleLogoutClick}
                className="h-11 px-3 rounded-xl bg-slate-800 hover:bg-[#DC2626] text-xs sm:text-sm font-semibold text-slate-200 hover:text-white flex items-center gap-1.5 transition duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] cursor-pointer"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Offline banner */}
      {isOffline && (
        <div
          role="alert"
          className="bg-[#DC2626] text-white px-4 sm:px-5 py-2.5 text-xs sm:text-sm font-semibold flex items-center gap-2 shrink-0"
        >
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>
            You are offline — check your network connection. Placing orders is disabled until back online.
          </span>
        </div>
      )}

      {/* Toast notification (with 10s Undo when an order was just placed) */}
      {toast && (
        <div
          role="status"
          className={`fixed top-16 right-4 left-4 sm:left-auto z-[70] sm:max-w-md rounded-2xl px-4 py-3 shadow-xl border flex items-center justify-between gap-3 transition duration-150 ${toast.type === 'error'
            ? 'bg-[#DC2626] text-white border-red-700'
            : 'bg-[#0F172A] text-white border-slate-700'
            }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {toast.type === 'error' ? (
              <AlertCircle className="w-5 h-5 shrink-0" />
            ) : (
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            )}
            <span className="text-xs sm:text-sm font-semibold break-words">
              {toast.message}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {toast.undoOrder && isAdmin && (
              <button
                type="button"
                disabled={undoBusy}
                onClick={handleUndoOrder}
                className="h-11 px-3 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition duration-150 active:scale-[0.98]"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>{undoBusy ? 'Undoing...' : `Undo (${toast.undoSeconds}s)`}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setToast(null)}
              className="w-11 h-11 flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 cursor-pointer transition duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Live print status bar for newly placed order */}
      {orderSuccess && (
        <div
          role="status"
          className={`px-4 sm:px-5 py-2.5 border-b flex flex-wrap items-center justify-between gap-3 shrink-0 ${hasSuccessPrintFailure
            ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-200'
            : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-950 dark:text-emerald-200'
            }`}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <p className="text-sm font-bold">
              Order #{orderSuccess.order_no} · Serial #{orderSuccess.serial_no ?? orderSuccess.id} · {formatPrice(orderSuccess.total)}
            </p>

            {successSlipStatuses.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {successSlipStatuses.map((job) => (
                  <span
                    key={job.id}
                    className={`text-xs font-bold px-2.5 py-0.5 rounded-full border capitalize ${getPrintStatusChip(
                      job.status
                    )}`}
                  >
                    {job.printer}: {job.status}
                  </span>
                ))}
              </div>
            )}

            {hasSuccessPrintFailure && (
              <span className="text-xs font-semibold text-[#DC2626] dark:text-red-300">
                Slip failed to print — retry or check Failed Prints
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {successSlipStatuses
              .filter((j) => j.status === 'failed')
              .map((job) => (
                <button
                  key={job.id}
                  type="button"
                  disabled={retryingJobId === job.id}
                  onClick={() => handleRetryPrintJob(job.id)}
                  className="min-h-[44px] px-3.5 rounded-xl bg-[#DC2626] hover:bg-red-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 cursor-pointer capitalize transition duration-150 active:scale-[0.98]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>
                    {retryingJobId === job.id
                      ? 'Retrying...'
                      : `Retry ${job.printer}`}
                  </span>
                </button>
              ))}
            <button
              type="button"
              onClick={() => setActiveView('orders')}
              className="min-h-[44px] px-3.5 rounded-xl bg-[var(--pos-card)] border border-[var(--pos-border)] hover:border-[#EA580C] text-[var(--pos-text)] text-xs sm:text-sm font-semibold cursor-pointer transition duration-150 active:scale-[0.98]"
            >
              View Orders
            </button>
            <button
              type="button"
              onClick={() => setOrderSuccess(null)}
              className="w-11 h-11 flex items-center justify-center rounded-xl bg-[var(--pos-card)]/80 hover:bg-[var(--pos-card)] text-[var(--pos-text)] cursor-pointer transition duration-150"
              aria-label="Dismiss order confirmation"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {activeView === 'orders' ? (
        <main className="flex-1 flex flex-col min-h-0">
          <OrdersScreen
            failedJobs={failedJobs}
            onRetryPrintJob={handleRetryPrintJob}
            retryingJobId={retryingJobId}
            onReprint={handleReprint}
            onRepeatOrder={handleRepeatOrder}
            onShowToast={showToast}
            reprintingKey={reprintingKey}
            onRefreshFailedJobs={refreshFailedJobs}
            onOrdersSummaryChange={refreshOrdersAndSales}
          />
        </main>
      ) : (
        <>
          <main className="flex-1 flex flex-col md:flex-row min-h-0">
            {/* Left categories + center menu grid */}
            <div className="flex-1 flex flex-col min-w-0 min-h-0">
              {error ? (
                <div className="m-4 p-4 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-[#DC2626] dark:text-red-300 flex items-center justify-between gap-3">
                  <span className="text-sm font-medium">{error}</span>
                  <button
                    type="button"
                    onClick={loadMenu}
                    className="min-h-[44px] px-4 rounded-xl bg-[#DC2626] text-white text-sm font-semibold hover:bg-red-700 cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              ) : !menu ? (
                <MenuSkeleton />
              ) : (
                <MenuScreen
                  menu={menu}
                  orders={orderHistory}
                  cart={cart}
                  search={search}
                  onSearchChange={setSearch}
                  searchInputRef={searchInputRef}
                  onSelectVariant={handleSelectVariant}
                  onSelectDeal={handleSelectDeal}
                />
              )}
            </div>

            {/* Desktop / tablet fixed right cart panel (~380px) */}
            <aside className="hidden md:flex md:w-[340px] lg:w-[380px] shrink-0 border-l border-[var(--pos-border)] flex-col min-h-0">
              <CartPanel {...cartPanelProps} />
            </aside>
          </main>

          {/* Phone sticky bottom bar */}
          <div className="md:hidden fixed inset-x-0 bottom-0 z-30 bg-[var(--pos-card)] border-t border-[var(--pos-border)] px-4 py-3 shadow-[0_-4px_16px_rgba(15,23,42,0.12)]">
            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              className="w-full h-12 px-5 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] active:scale-[0.98] text-white font-bold text-sm shadow-md shadow-orange-600/20 flex items-center justify-center gap-2 cursor-pointer transition duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
            >
              <ShoppingBag className="w-4 h-4 shrink-0" />
              <span>
                View cart ({totalQty} {totalQty === 1 ? 'item' : 'items'} - {formatPrice(total)})
              </span>
              {heldOrders.length > 0 && (
                <span className="ml-1 text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-amber-400 text-slate-950">
                  {heldOrders.length} held
                </span>
              )}
            </button>
          </div>

          {/* Phone bottom sheet cart */}
          {mobileCartOpen && (
            <div
              className="md:hidden fixed inset-0 z-50 flex flex-col justify-end bg-slate-950/55 backdrop-blur-[2px] animate-pos-fade"
              onClick={() => setMobileCartOpen(false)}
              role="dialog"
              aria-modal="true"
              aria-label="Shopping cart"
            >
              <div
                className="w-full h-[85vh] rounded-t-2xl overflow-hidden shadow-2xl bg-[var(--pos-card)] animate-pos-sheet"
                onClick={(e) => e.stopPropagation()}
              >
                <CartPanel
                  {...cartPanelProps}
                  onCloseMobile={() => setMobileCartOpen(false)}
                />
              </div>
            </div>
          )}
        </>
      )}

      {/* Footer branding */}
      <footer className="shrink-0 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 border-t border-[var(--pos-border)] bg-[var(--pos-card)] px-4 py-2 mb-[72px] md:mb-0 text-[11px] text-center text-[var(--pos-muted)]">
        <img src="/images/genz-logo.png" alt="Gen-Z Tech" className="h-7 w-auto shrink-0" />
        <span>
          &copy; {new Date().getFullYear()} Gen-Z Tech. All rights reserved. &middot; Powered by Gen-Z Tech
        </span>
      </footer>

      {/* Review before placing modal */}
      <OrderConfirmModal
        open={reviewOpen}
        items={cart}
        orderType={orderType}
        tableNo={tableNo}
        customerName={
          paymentMethod === 'credit'
            ? selectedCreditCustomer?.name || ''
            : customerName
        }
        customerPhone={customerPhone}
        deliveryAddress={deliveryAddress}
        paymentMethod={paymentMethod}
        paidNow={
          paymentMethod === 'credit' && Number(paidNow) > 0 ? Number(paidNow) : 0
        }
        paidNowMethod={paidNowMethod}
        subtotal={subtotal}
        taxPercent={pricing.taxPercent}
        taxAmount={pricing.taxAmount}
        serviceChargePercent={pricing.serviceChargePercent}
        serviceCharge={pricing.serviceCharge}
        deliveryCharge={pricing.deliveryCharge}
        total={total}
        cashReceived={cashReceived}
        submitting={placing}
        onBack={() => setReviewOpen(false)}
        onConfirm={handleConfirmPlaceOrder}
      />

      <ChangePasswordModal
        open={changePasswordOpen}
        onClose={() => setChangePasswordOpen(false)}
      />

      <CashierCustomersModal
        open={customersModalOpen}
        onClose={() => {
          setCustomersModalOpen(false);
          refreshCustomers();
        }}
        onShowToast={showToast}
      />

      {/* Order placed / slip failed popup */}
      {printModal && (
        <SuccessModal
          status={printModal.status}
          orderNumber={printModal.orderNumber}
          failed={(printModal.failedJobs || []).map((job) =>
            job.printer === 'cashier' ? 'receipt' : job.printer
          )}
          reprinting={reprinting}
          onReprint={handleModalReprint}
          printStatus={printModal.printStatus}
          printJobs={printModal.printJobs}
          orderSummary={printModal.orderSummary || orderSuccess}
          printingTargets={printingTargets}
          onPrintTarget={handleManualPrintTarget}
          onRetryJob={handleRetryPrintJob}
          onClose={() => {
            if (reprinting) return;
            setPrintModal(null);
          }}
        />
      )}

      {openShiftModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 p-5 shadow-xl">
            <h2 className="text-lg font-bold mb-3">Open Shift</h2>
            <div className="space-y-3">
              <label className="block text-sm">
                Opening float (cash in drawer)
                <input
                  type="number"
                  value={openShiftCash}
                  onChange={(e) => setOpenShiftCash(e.target.value)}
                  className="mt-1 w-full rounded-lg border px-3 py-2"
                />
              </label>
              <label className="block text-sm">
                Notes
                <input
                  type="text"
                  value={openShiftNotes}
                  onChange={(e) => setOpenShiftNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border px-3 py-2"
                />
              </label>
            </div>
            <div className="mt-4 flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setOpenShiftModalOpen(false)}
                className="px-4 py-2 rounded-lg border text-sm"
                disabled={openShiftBusy}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleOpenShift}
                className="px-4 py-2 rounded-lg bg-[#EA580C] text-white text-sm font-bold"
                disabled={openShiftBusy}
              >
                {openShiftBusy ? 'Opening…' : 'Open Shift'}
              </button>
            </div>
          </div>
        </div>
      )}

      {closeShiftModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-5 shadow-xl max-h-[90vh] overflow-y-auto">
            <h2 className="text-lg font-bold mb-3">Close Shift (Z-Report)</h2>
            <div className="space-y-3">
              <label className="block text-sm">
                Closing cash (counted)
                <input
                  type="number"
                  value={closeShiftClosingCash}
                  onChange={(e) => setCloseShiftClosingCash(e.target.value)}
                  className="mt-1 w-full rounded-lg border px-3 py-2"
                />
              </label>
              <label className="block text-sm">
                Notes
                <input
                  type="text"
                  value={closeShiftNotes}
                  onChange={(e) => setCloseShiftNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border px-3 py-2"
                />
              </label>
            </div>
            {(closeShiftResult || closeShiftPreview?.summary) && (
              <div className="mt-3 space-y-2">
                <ZReportCard
                  compact
                  title={closeShiftResult ? 'Final Z-Report' : 'Current Shift Preview'}
                  report={
                    closeShiftResult
                      ? { ...closeShiftResult.shift, ...closeShiftResult.summary }
                      : { ...closeShiftPreview.openShift, ...closeShiftPreview.summary }
                  }
                />
                {closeShiftResult && (
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {closeShiftResult.print?.ok ? 'Z-Report printed.' : 'Print failed.'}
                  </p>
                )}
              </div>
            )}
            <div className="mt-4 flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setCloseShiftModalOpen(false)}
                className="px-4 py-2 rounded-lg border text-sm"
                disabled={closeShiftBusy}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCloseShift}
                className="px-4 py-2 rounded-lg bg-[#EA580C] text-white text-sm font-bold"
                disabled={closeShiftBusy}
              >
                {closeShiftBusy ? 'Closing…' : 'Close Shift'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
