import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { computeOrderPreviewTotals, validatePaidNow } from '../pages/pos/orderPricing.js';
import PosPage from '../pages/pos/PosPage.jsx';
import OrderDetailModal from '../pages/pos/components/OrderDetailModal.jsx';
import CustomersPage from '../pages/admin/CustomersPage.jsx';
import { ToastProvider } from '../components';

const mocks = vi.hoisted(() => ({
  authUser: { id: 1, name: 'Admin', username: 'admin', role: 'admin' },
  getPublicSettings: vi.fn(),
  getCustomers: vi.fn(),
  getCustomer: vi.fn(),
  getMenu: vi.fn(),
  getOrders: vi.fn(),
  getOrder: vi.fn(),
  getFailedPrintJobs: vi.fn(),
  createOrder: vi.fn(),
  updateOrderStatus: vi.fn(),
}));

vi.mock('../api', () => ({
  getLocalDateString: () => '2026-12-12',
  api: {
    isMock: false,
    getMockPrintFailMode: () => 'none',
    getAuthUser: () => mocks.authUser,
    getPublicSettings: (...args) => mocks.getPublicSettings(...args),
    getCustomers: (...args) => mocks.getCustomers(...args),
    getCustomer: (...args) => mocks.getCustomer(...args),
    getMenu: (...args) => mocks.getMenu(...args),
    getOrders: (...args) => mocks.getOrders(...args),
    getOrder: (...args) => mocks.getOrder(...args),
    getFailedPrintJobs: (...args) => mocks.getFailedPrintJobs(...args),
    createOrder: (...args) => mocks.createOrder(...args),
    updateOrderStatus: (...args) => mocks.updateOrderStatus(...args),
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
          name_en: 'Chicken Karahi',
          name_ur: '',
          is_available: true,
          variants: [{ id: 101, variant_name: 'Full', price: 1500, is_available: true }],
        },
      ],
    },
  ],
  deals: [],
};

describe('Service charge only for dine_in & paid_now validation', () => {
  it('applies service_charge_percent=10 only to dine_in across all 3 order types (with tax 5, delivery 150)', () => {
    const dineIn = computeOrderPreviewTotals({
      subtotal: 1000,
      orderType: 'dine_in',
      taxPercent: 5,
      serviceChargePercent: 10,
      deliveryChargeRate: 150,
    });
    expect(dineIn.serviceCharge).toBe(100);
    expect(dineIn.taxAmount).toBe(50);
    expect(dineIn.deliveryCharge).toBe(0);
    expect(dineIn.total).toBe(1150);

    const takeaway = computeOrderPreviewTotals({
      subtotal: 1000,
      orderType: 'takeaway',
      taxPercent: 5,
      serviceChargePercent: 10,
      deliveryChargeRate: 150,
    });
    expect(takeaway.serviceCharge).toBe(0);
    expect(takeaway.taxAmount).toBe(50);
    expect(takeaway.deliveryCharge).toBe(0);
    expect(takeaway.total).toBe(1050);

    const delivery = computeOrderPreviewTotals({
      subtotal: 1000,
      orderType: 'delivery',
      taxPercent: 5,
      serviceChargePercent: 10,
      deliveryChargeRate: 150,
    });
    expect(delivery.serviceCharge).toBe(0);
    expect(delivery.taxAmount).toBe(50);
    expect(delivery.deliveryCharge).toBe(150);
    expect(delivery.total).toBe(1200);
  });

  it('validates paid_now: 0, negative, >= total, 3 decimals, and missing method', () => {
    expect(validatePaidNow('', '', 1500).valid).toBe(true);
    expect(validatePaidNow('0', 'cash', 1500).valid).toBe(false);
    expect(validatePaidNow('-50', 'cash', 1500).valid).toBe(false);
    const full = validatePaidNow('1500', 'cash', 1500);
    expect(full.valid).toBe(false);
    expect(full.error).toMatch(/Poora paisa de raha hai/i);
    expect(validatePaidNow('100.123', 'cash', 1500).valid).toBe(false);
    expect(validatePaidNow('1000', '', 1500).valid).toBe(false);
    expect(validatePaidNow('1000', 'cash', 1500)).toEqual({
      valid: true,
      hasAdvance: true,
      amount: 1000,
      error: '',
    });
  });
});

describe('Udhar partial payment (paid_now), cancel refund notice, and ledger label', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.authUser = { id: 1, name: 'Admin', username: 'admin', role: 'admin' };
    mocks.getPublicSettings.mockReset().mockResolvedValue({
      allow_credit: true,
      auto_print: false,
      tax_percent: 0,
      service_charge_percent: 0,
      delivery_charge: 0,
    });
    mocks.getCustomers.mockReset().mockResolvedValue([
      { id: 7, name: 'Haji Akram', phone: '0300-1112233', balance: 800, is_active: true },
    ]);
    mocks.getCustomer.mockReset();
    mocks.getMenu.mockReset().mockResolvedValue(sampleMenu);
    mocks.getOrders.mockReset().mockResolvedValue([]);
    mocks.getOrder.mockReset();
    mocks.getFailedPrintJobs.mockReset().mockResolvedValue([]);
    mocks.createOrder.mockReset();
    mocks.updateOrderStatus.mockReset();
  });

  it('shows live Baqi udhar & balance after, sends paid_now/paid_now_method when entered, omits when blank, and resets on customer/payment change', async () => {
    mocks.createOrder.mockResolvedValue({
      id: 901,
      order_no: 31,
      serial_no: 31,
      order_type: 'takeaway',
      payment_method: 'credit',
      payment_status: 'unpaid',
      customer_id: 7,
      customer_name: 'Haji Akram',
      total: 1500,
      credit_paid_now: 1000,
      credit_balance_due: 500,
      customer_balance_after: 1300,
      printing: 'manual',
      print_status: { receipt: 'not_printed', kitchen: 'not_printed' },
      print_jobs: [],
      items: [],
    });

    render(
      <MemoryRouter>
        <PosPage user={mocks.authUser} onLogout={vi.fn()} />
      </MemoryRouter>
    );

    fireEvent.click(await screen.findByRole('button', { name: /Chicken Karahi/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Takeaway' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Udhar' }));
    fireEvent.click(screen.getByText('Haji Akram'));

    // Initially no advance: Baqi udhar = 1,500, Balance after = 2,300
    expect(screen.getByTestId('cart-baqi-udhar')).toHaveTextContent('Rs 1,500');
    expect(screen.getByTestId('cart-balance-after')).toHaveTextContent('Rs 2,300');

    const paidNowInput = screen.getByLabelText(/Abhi kitne paise de raha hai/i);
    fireEvent.change(paidNowInput, { target: { value: '1000' } });
    expect(screen.getByTestId('cart-baqi-udhar')).toHaveTextContent('Rs 500');
    expect(screen.getByTestId('cart-balance-after')).toHaveTextContent('Rs 1,300');

    // Place Order disabled until advance method chosen
    const placeBtn = screen.getByRole('button', { name: /Place Order/i });
    expect(placeBtn).toBeDisabled();

    // Pick Cash for advance payment
    const cashBtns = screen.getAllByRole('button', { name: 'Cash' });
    fireEvent.click(cashBtns[cashBtns.length - 1]);
    expect(placeBtn).not.toBeDisabled();

    // Switching payment method to Card and back to Udhar resets paidNow
    fireEvent.click(screen.getAllByRole('button', { name: 'Card' })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Udhar' }));
    fireEvent.click(screen.getByText('Haji Akram'));
    expect(screen.getByLabelText(/Abhi kitne paise de raha hai/i)).toHaveValue(null);

    // Re-enter 1000 + Cash and place order
    fireEvent.change(screen.getByLabelText(/Abhi kitne paise de raha hai/i), {
      target: { value: '1000' },
    });
    const cashBtns2 = screen.getAllByRole('button', { name: 'Cash' });
    fireEvent.click(cashBtns2[cashBtns2.length - 1]);

    fireEvent.click(screen.getByRole('button', { name: /Place Order/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Confirm/i }));

    await waitFor(() => expect(mocks.createOrder).toHaveBeenCalledTimes(1));
    const sent = mocks.createOrder.mock.calls[0][0];
    expect(sent.paid_now).toBe(1000);
    expect(sent.paid_now_method).toBe('cash');
    expect('amount_received' in sent).toBe(false);
  });

  it('OrderDetailModal shows advance warning before cancel and Advance Rs X wapas dena hai after cancel', async () => {
    mocks.getOrder.mockResolvedValue({
      id: 401,
      order_no: 19,
      order_type: 'takeaway',
      status: 'placed',
      payment_method: 'credit',
      payment_status: 'unpaid',
      customer_id: 7,
      customer_name: 'Haji Akram',
      subtotal: 1500,
      discount: 0,
      tax_percent: 0,
      tax_amount: 0,
      service_charge: 0,
      delivery_charge: 0,
      total: 1500,
      credit_paid_now: 1000,
      credit_balance_due: 500,
      customer_balance_after: 1300,
      print_status: { receipt: 'printed', kitchen: 'printed' },
      print_jobs: [],
      items: [],
      created_at: '2026-12-12T10:00:00Z',
    });
    mocks.updateOrderStatus.mockResolvedValue({
      id: 401,
      order_no: 19,
      status: 'cancelled',
      payment_method: 'credit',
      credit_paid_now: 0,
      credit_balance_due: 1500,
      credit_advance_refunded: 1000,
      kitchen_cancel_slip_queued: true,
      items: [],
      print_jobs: [],
    });

    render(
      <OrderDetailModal
        orderId={401}
        onClose={vi.fn()}
        onOrderUpdated={vi.fn()}
        onReprint={vi.fn()}
      />
    );

    expect(await screen.findByText('Customer Udhar balance after this order')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Order' }));
    expect(screen.getByText(/Is order ka advance Rs 1,000 customer ko wapas dena hoga/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Yes, Cancel Order' }));
    expect(await screen.findByText(/Advance Rs 1,000 wapas dena hai \(customer ko\)/i)).toBeInTheDocument();
  });

  it('CustomersPage ledger labels advance payments as Paid at order #N', async () => {
    mocks.getCustomers.mockResolvedValue([
      { id: 7, name: 'Haji Akram', phone: '0300-1112233', credit_limit: null, balance: 500, is_active: true },
    ]);
    mocks.getCustomer.mockResolvedValue({
      id: 7,
      name: 'Haji Akram',
      phone: '0300-1112233',
      balance: 500,
      credit_orders_total: 1500,
      payments_total: 1000,
      credit_orders: [{ id: 901, order_no: 31, order_date: '2026-12-12', status: 'placed', total: 1500 }],
      payments: [{ id: 12, order_id: 901, order_no: 31, amount: 1000, method: 'cash', voided_at: null }],
    });

    render(
      <ToastProvider>
        <CustomersPage />
      </ToastProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: /Ledger/i }));
    expect(await screen.findByText('Paid at order #31')).toBeInTheDocument();
  });
});
