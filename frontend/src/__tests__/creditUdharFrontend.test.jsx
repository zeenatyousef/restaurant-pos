import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PosPage from '../pages/pos/PosPage.jsx';
import OrderDetailModal from '../pages/pos/components/OrderDetailModal.jsx';
import CashierCustomersModal from '../pages/pos/components/CashierCustomersModal.jsx';
import SettingsPage from '../pages/admin/SettingsPage.jsx';
import CustomersPage from '../pages/admin/CustomersPage.jsx';
import ZReportCard from '../components/ZReportCard.jsx';
import { ToastProvider } from '../components';
import { saveActiveCart, loadActiveCart } from '../pages/pos/activeCartStorage.js';

const mocks = vi.hoisted(() => ({
  authUser: { id: 2, name: 'Rabia', username: 'rabia', role: 'cashier' },
  getPublicSettings: vi.fn(),
  getMenu: vi.fn(),
  getOrders: vi.fn(),
  getOrder: vi.fn(),
  getFailedPrintJobs: vi.fn(),
  getCustomers: vi.fn(),
  getCustomer: vi.fn(),
  createCustomer: vi.fn(),
  recordCustomerPayment: vi.fn(),
  createOrder: vi.fn(),
  getSettings: vi.fn(),
  updateSettings: vi.fn(),
}));

vi.mock('../api', () => ({
  getLocalDateString: () => '2026-12-11',
  api: {
    getAuthUser: () => mocks.authUser,
    getPublicSettings: (...args) => mocks.getPublicSettings(...args),
    getMenu: (...args) => mocks.getMenu(...args),
    getOrders: (...args) => mocks.getOrders(...args),
    getOrder: (...args) => mocks.getOrder(...args),
    getFailedPrintJobs: (...args) => mocks.getFailedPrintJobs(...args),
    getCustomers: (...args) => mocks.getCustomers(...args),
    getCustomer: (...args) => mocks.getCustomer(...args),
    createCustomer: (...args) => mocks.createCustomer(...args),
    recordCustomerPayment: (...args) => mocks.recordCustomerPayment(...args),
    createOrder: (...args) => mocks.createOrder(...args),
    getSettings: (...args) => mocks.getSettings(...args),
    updateSettings: (...args) => mocks.updateSettings(...args),
  },
}));

const sampleMenu = {
  categories: [
    {
      id: 1,
      name: 'BBQ',
      items: [
        {
          id: 10,
          name_en: 'Chicken Tikka',
          name_ur: '',
          is_available: true,
          variants: [{ id: 101, variant_name: 'Full', price: 450, is_available: true }],
        },
      ],
    },
  ],
  deals: [],
};

describe('Udhar (customer credit) frontend', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.authUser = { id: 2, name: 'Rabia', username: 'rabia', role: 'cashier' };
    mocks.getPublicSettings.mockReset();
    mocks.getMenu.mockReset().mockResolvedValue(sampleMenu);
    mocks.getOrders.mockReset().mockResolvedValue([]);
    mocks.getOrder.mockReset();
    mocks.getFailedPrintJobs.mockReset().mockResolvedValue([]);
    mocks.getCustomers.mockReset().mockResolvedValue([
      { id: 7, name: 'Haji Akram', phone: '0300-1112233', balance: 500, is_active: true },
    ]);
    mocks.getCustomer.mockReset();
    mocks.createCustomer.mockReset();
    mocks.recordCustomerPayment.mockReset();
    mocks.createOrder.mockReset();
    mocks.getSettings.mockReset();
    mocks.updateSettings.mockReset();
  });

  it('hides Udhar when OFF and when /settings/public fails', async () => {
    mocks.getPublicSettings.mockRejectedValueOnce(new Error('Network error'));
    const { unmount } = render(
      <MemoryRouter>
        <PosPage user={mocks.authUser} onLogout={vi.fn()} />
      </MemoryRouter>
    );
    await screen.findAllByText('Chicken Tikka');
    expect(screen.queryByRole('button', { name: 'Udhar' })).not.toBeInTheDocument();
    unmount();

    mocks.getPublicSettings.mockResolvedValueOnce({ allow_credit: false });
    render(
      <MemoryRouter>
        <PosPage user={mocks.authUser} onLogout={vi.fn()} />
      </MemoryRouter>
    );
    await screen.findAllByText('Chicken Tikka');
    expect(screen.queryByRole('button', { name: 'Udhar' })).not.toBeInTheDocument();
  });

  it('shows Udhar when ON, requires customer, sends credit + customer_id without amount_received, and cashier new-customer has no limit', async () => {
    mocks.getPublicSettings.mockResolvedValue({ allow_credit: true, tax_percent: 0, service_charge_percent: 0, delivery_charge: 0 });
    mocks.createOrder.mockResolvedValueOnce({
      id: 99,
      order_no: 1,
      serial_no: 1,
      order_type: 'takeaway',
      payment_method: 'credit',
      payment_status: 'unpaid',
      customer_id: 7,
      customer_name: 'Haji Akram',
      total: 450,
      items: [],
      print_jobs: [],
    });

    render(
      <MemoryRouter>
        <PosPage user={mocks.authUser} onLogout={vi.fn()} />
      </MemoryRouter>
    );

    const itemBtn = await screen.findByRole('button', { name: /Chicken Tikka/i });
    fireEvent.click(itemBtn);
    fireEvent.click(screen.getByRole('button', { name: 'Takeaway' }));

    const udharBtn = await screen.findByRole('button', { name: 'Udhar' });
    fireEvent.click(udharBtn);

    expect(screen.queryByLabelText(/Amount Received/i)).not.toBeInTheDocument();

    // Cashier new-customer mini-form has NO credit limit input
    fireEvent.click(screen.getByRole('button', { name: /New Customer/i }));
    expect(screen.queryByPlaceholderText(/limit/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    // Place Order disabled until customer selected
    const placeBtn = screen.getByRole('button', { name: /Place Order/i });
    expect(placeBtn).toBeDisabled();

    fireEvent.click(screen.getByText('Haji Akram'));
    expect(placeBtn).not.toBeDisabled();

    fireEvent.click(placeBtn);
    const confirmBtn = await screen.findByRole('button', { name: /Confirm/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(mocks.createOrder).toHaveBeenCalledTimes(1));
    const payload = mocks.createOrder.mock.calls[0][0];
    expect(payload.payment_method).toBe('credit');
    expect(payload.customer_id).toBe(7);
    expect('amount_received' in payload).toBe(false);
  });

  it('resets stored credit cart to cash and clears customerId when allow_credit is OFF', async () => {
    saveActiveCart(mocks.authUser, {
      items: [{ type: 'variant', variant_id: 101, qty: 1, notes: '' }],
      orderType: 'takeaway',
      paymentMethod: 'credit',
      customerId: 7,
    });
    expect(loadActiveCart(mocks.authUser)?.paymentMethod).toBe('credit');

    mocks.getPublicSettings.mockResolvedValue({ allow_credit: false });
    render(
      <MemoryRouter>
        <PosPage user={mocks.authUser} onLogout={vi.fn()} />
      </MemoryRouter>
    );

    await screen.findAllByText('Chicken Tikka');
    await waitFor(() => {
      const saved = loadActiveCart(mocks.authUser);
      expect(saved?.paymentMethod).toBe('cash');
      expect(saved?.customerId).toBe(null);
    });
  });

  it('validates wapsi amount > 0 and <= balance in CashierCustomersModal', async () => {
    mocks.getCustomers.mockResolvedValue([{ id: 7, name: 'Haji Akram', phone: '0300-1112233', balance: 500 }]);
    mocks.getCustomer.mockResolvedValue({
      id: 7,
      name: 'Haji Akram',
      phone: '0300-1112233',
      balance: 500,
      credit_orders_total: 500,
      payments_total: 0,
      credit_orders: [],
      payments: [],
    });

    render(<CashierCustomersModal open={true} onClose={vi.fn()} onShowToast={vi.fn()} />);
    fireEvent.click(await screen.findByText('Haji Akram'));
    const input = await screen.findByLabelText(/Amount \(Rs\)/i);

    fireEvent.change(input, { target: { value: '600' } });
    fireEvent.click(screen.getByRole('button', { name: 'Record Payment' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/cannot exceed balance/i);
    expect(mocks.recordCustomerPayment).not.toHaveBeenCalled();
  });

  it('hides Mark Paid and payment controls on credit orders for both cashier and admin', async () => {
    const creditOrder = {
      id: 301,
      order_no: 11,
      order_type: 'takeaway',
      status: 'placed',
      payment_method: 'credit',
      payment_status: 'unpaid',
      customer_id: 7,
      customer_name: 'Haji Akram',
      subtotal: 450,
      discount: 0,
      tax_percent: 0,
      tax_amount: 0,
      service_charge: 0,
      delivery_charge: 0,
      total: 450,
      items: [],
      print_jobs: [],
      created_at: '2026-12-11T10:00:00Z',
    };

    mocks.getOrder.mockResolvedValue(creditOrder);
    const { rerender } = render(
      <OrderDetailModal orderId={301} onClose={vi.fn()} onOrderUpdated={vi.fn()} onReprint={vi.fn()} />
    );
    expect(await screen.findByText('UDHAR – Haji Akram')).toBeInTheDocument();
    expect(screen.getByText(/customer ki wapsi se settle hota hai/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark Paid' })).not.toBeInTheDocument();

    mocks.authUser = { id: 1, name: 'Admin', username: 'admin', role: 'admin' };
    rerender(
      <OrderDetailModal orderId={301} onClose={vi.fn()} onOrderUpdated={vi.fn()} onReprint={vi.fn()} />
    );
    expect(screen.queryByRole('button', { name: 'Mark Paid' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Update Payment' })).not.toBeInTheDocument();
  });

  it('admin SettingsPage sends boolean allow_credit in PUT /settings', async () => {
    mocks.getSettings.mockResolvedValueOnce({
      restaurant_name: 'Khan Dera',
      address: '',
      phone: '',
      receipt_footer: '',
      tax_percent: '0',
      service_charge_percent: '0',
      delivery_charge: '0',
      allow_credit: false,
      cashier_printer: '',
      kitchen_printer_ip: '',
    });
    mocks.updateSettings.mockResolvedValueOnce({});

    render(
      <ToastProvider>
        <SettingsPage />
      </ToastProvider>
    );

    const toggle = await screen.findByRole('switch', { name: /Udhar/i });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(screen.getByRole('button', { name: /Save Settings/i }));
    await waitFor(() => expect(mocks.updateSettings).toHaveBeenCalledTimes(1));
    expect(mocks.updateSettings.mock.calls[0][0].allow_credit).toBe(true);
  });

  it('renders CustomersPage list and balances', async () => {
    mocks.getCustomers.mockResolvedValueOnce([
      { id: 7, name: 'Haji Akram', phone: '0300-1112233', credit_limit: null, balance: 1200, is_active: true },
    ]);
    render(
      <ToastProvider>
        <CustomersPage />
      </ToastProvider>
    );
    expect(await screen.findByText('Haji Akram')).toBeInTheDocument();
    expect(screen.getByText('Rs 1,200')).toBeInTheDocument();
  });

  it('ZReportCard shows credit lines only when > 0 and keeps backend expectedCash', () => {
    const { rerender } = render(
      <ZReportCard
        report={{
          opening_cash: 1000,
          sales_total: 500,
          cash_sales_gross: 500,
          card_sales: 0,
          online_sales: 0,
          credit_sales: 0,
          credit_recoveries_cash: 0,
          credit_recoveries_card: 0,
          credit_recoveries_online: 0,
          expected_cash: 1500,
        }}
      />
    );
    expect(screen.queryByTestId('zreport-credit-sales')).not.toBeInTheDocument();

    rerender(
      <ZReportCard
        report={{
          opening_cash: 1000,
          sales_total: 900,
          cash_sales_gross: 500,
          credit_sales: 400,
          credit_recoveries_cash: 250,
          credit_recoveries_card: 0,
          credit_recoveries_online: 0,
          expected_cash: 1750,
        }}
      />
    );
    expect(screen.getByTestId('zreport-credit-sales')).toHaveTextContent('Rs 400');
    expect(screen.getByTestId('zreport-credit-recoveries-cash')).toHaveTextContent('Rs 250');
    expect(screen.getByTestId('zreport-expected-cash')).toHaveTextContent('Rs 1,750');
  });
});
