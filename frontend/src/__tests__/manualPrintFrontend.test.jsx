import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SuccessModal from '../pages/pos/components/SuccessModal.jsx';
import OrdersScreen from '../pages/pos/components/OrdersScreen.jsx';
import OrderDetailModal from '../pages/pos/components/OrderDetailModal.jsx';
import SettingsPage from '../pages/admin/SettingsPage.jsx';
import PosPage from '../pages/pos/PosPage.jsx';
import { ToastProvider } from '../components';

const mocks = vi.hoisted(() => ({
  authUser: { id: 1, name: 'Admin', username: 'admin', role: 'admin' },
  getPublicSettings: vi.fn(),
  getCustomers: vi.fn(),
  getMenu: vi.fn(),
  getOrders: vi.fn(),
  getOrder: vi.fn(),
  getFailedPrintJobs: vi.fn(),
  createOrder: vi.fn(),
  printOrder: vi.fn(),
  retryPrintJob: vi.fn(),
  updateOrderStatus: vi.fn(),
  getSettings: vi.fn(),
  updateSettings: vi.fn(),
}));

vi.mock('../api', () => ({
  getLocalDateString: () => '2026-12-12',
  api: {
    isMock: false,
    getMockPrintFailMode: () => 'none',
    getAuthUser: () => mocks.authUser,
    getPublicSettings: (...args) => mocks.getPublicSettings(...args),
    getCustomers: (...args) => mocks.getCustomers(...args),
    getMenu: (...args) => mocks.getMenu(...args),
    getOrders: (...args) => mocks.getOrders(...args),
    getOrder: (...args) => mocks.getOrder(...args),
    getFailedPrintJobs: (...args) => mocks.getFailedPrintJobs(...args),
    createOrder: (...args) => mocks.createOrder(...args),
    printOrder: (...args) => mocks.printOrder(...args),
    retryPrintJob: (...args) => mocks.retryPrintJob(...args),
    updateOrderStatus: (...args) => mocks.updateOrderStatus(...args),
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
          variants: [{ id: 101, variant_name: 'Full', price: 500, is_available: true }],
        },
      ],
    },
  ],
  deals: [],
};

describe('Manual printing frontend', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.authUser = { id: 1, name: 'Admin', username: 'admin', role: 'admin' };
    mocks.getPublicSettings.mockReset().mockResolvedValue({
      allow_credit: false,
      auto_print: false,
      tax_percent: 0,
      service_charge_percent: 0,
      delivery_charge: 0,
    });
    mocks.getCustomers.mockReset().mockResolvedValue([]);
    mocks.getMenu.mockReset().mockResolvedValue(sampleMenu);
    mocks.getOrders.mockReset().mockResolvedValue([]);
    mocks.getOrder.mockReset();
    mocks.getFailedPrintJobs.mockReset().mockResolvedValue([]);
    mocks.createOrder.mockReset();
    mocks.printOrder.mockReset();
    mocks.retryPrintJob.mockReset();
    mocks.updateOrderStatus.mockReset();
    mocks.getSettings.mockReset();
    mocks.updateSettings.mockReset();
  });

  it('SuccessModal renders two print buttons in manual mode and old behavior in auto mode', () => {
    const { rerender } = render(
      <SuccessModal
        status="manual"
        orderNumber={15}
        printStatus={{ receipt: 'not_printed', kitchen: 'not_printed' }}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByRole('button', { name: 'Print Receipt' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print Kitchen Ticket' })).toBeInTheDocument();
    expect(screen.getByTestId('manual-receipt-status')).toHaveTextContent('Not printed');
    expect(screen.getByTestId('manual-kitchen-status')).toHaveTextContent('Not printed');
    expect(screen.getByText(/Kitchen ko order nahi gaya/i)).toBeInTheDocument();

    rerender(
      <SuccessModal
        status="manual"
        orderNumber={15}
        printStatus={{ receipt: 'queued', kitchen: 'printed' }}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByTestId('manual-receipt-status')).toHaveTextContent('Printing...');
    expect(screen.getByTestId('manual-kitchen-status')).toHaveTextContent('Printed');
    expect(screen.getByRole('button', { name: 'Reprint Kitchen Ticket' })).toBeInTheDocument();
    expect(screen.queryByText(/Kitchen ko order nahi gaya/i)).not.toBeInTheDocument();

    rerender(<SuccessModal status="success" orderNumber={15} onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Print Receipt' })).not.toBeInTheDocument();
    expect(screen.getByText('Receipt and kitchen slip printed')).toBeInTheDocument();
  });

  it('SuccessModal failed state shows backend error and Retry button', () => {
    const onRetryJob = vi.fn();
    render(
      <SuccessModal
        status="manual"
        orderNumber={16}
        printStatus={{ receipt: 'failed', kitchen: 'not_printed' }}
        printJobs={[{ id: 77, printer: 'cashier', status: 'failed', last_error: 'Printer offline' }]}
        onRetryJob={onRetryJob}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByTestId('manual-receipt-status')).toHaveTextContent('Failed');
    expect(screen.getByText('Printer offline')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetryJob).toHaveBeenCalledWith(77);
  });

  it('PosPage manual print sends {target} once on double-click, ignores not_printed in Failed Prints bar, and treats missing auto_print as true', async () => {
    let resolvePrint;
    mocks.printOrder.mockImplementation(
      () => new Promise((r) => { resolvePrint = r; })
    );
    mocks.createOrder.mockResolvedValueOnce({
      id: 501,
      order_no: 21,
      serial_no: 21,
      order_type: 'takeaway',
      payment_method: 'cash',
      payment_status: 'paid',
      total: 500,
      printing: 'manual',
      print_status: { receipt: 'not_printed', kitchen: 'not_printed' },
      print_jobs: [],
      items: [],
    });
    mocks.getOrder.mockResolvedValue({
      id: 501,
      order_no: 21,
      print_status: { receipt: 'printed', kitchen: 'not_printed' },
      print_jobs: [{ id: 1, printer: 'cashier', status: 'printed' }],
    });

    const { unmount } = render(
      <MemoryRouter>
        <PosPage user={mocks.authUser} onLogout={vi.fn()} />
      </MemoryRouter>
    );

    const itemBtn = await screen.findByRole('button', { name: /Chicken Tikka/i });
    fireEvent.click(itemBtn);
    fireEvent.click(screen.getByRole('button', { name: 'Takeaway' }));
    fireEvent.click(screen.getByRole('button', { name: /Place Order/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Confirm/i }));

    const printReceiptBtn = await screen.findByRole('button', { name: 'Print Receipt' });
    // Failed Prints bar must NOT show for not_printed
    expect(screen.queryByText(/Failed Prints/i)).not.toBeInTheDocument();

    // Double click sends only once
    fireEvent.click(printReceiptBtn);
    fireEvent.click(printReceiptBtn);
    expect(mocks.printOrder).toHaveBeenCalledTimes(1);
    expect(mocks.printOrder).toHaveBeenCalledWith(501, 'receipt');
    resolvePrint({ id: 1, status: 'pending' });
    unmount();

    // Missing auto_print in /settings/public -> treated as true (auto mode)
    mocks.getPublicSettings.mockResolvedValue({ allow_credit: false });
    mocks.createOrder.mockResolvedValueOnce({
      id: 502,
      order_no: 22,
      serial_no: 22,
      order_type: 'takeaway',
      payment_method: 'cash',
      payment_status: 'paid',
      total: 500,
      printing: 'auto',
      print_status: { receipt: 'queued', kitchen: 'queued' },
      print_jobs: [{ id: 2, printer: 'cashier', status: 'pending' }, { id: 3, printer: 'kitchen', status: 'pending' }],
      items: [],
    });
    mocks.getOrder.mockResolvedValue({
      id: 502,
      order_no: 22,
      print_status: { receipt: 'printed', kitchen: 'printed' },
      print_jobs: [{ id: 2, printer: 'cashier', status: 'printed' }, { id: 3, printer: 'kitchen', status: 'printed' }],
    });

    render(
      <MemoryRouter>
        <PosPage user={mocks.authUser} onLogout={vi.fn()} />
      </MemoryRouter>
    );
    fireEvent.click(await screen.findByRole('button', { name: /Chicken Tikka/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Takeaway' }));
    fireEvent.click(screen.getByRole('button', { name: /Place Order/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Confirm/i }));
    expect(await screen.findByText('Receipt and kitchen slip printed')).toBeInTheDocument();
  });

  it('OrdersScreen shows print badges, Kitchen not printed chip, and hides print buttons on cancelled orders', async () => {
    mocks.getOrders.mockResolvedValue([
      {
        id: 1,
        order_no: 1,
        serial_no: 1,
        order_date: '2026-12-12',
        order_type: 'takeaway',
        status: 'placed',
        payment_method: 'cash',
        payment_status: 'paid',
        total: 500,
        items: [{ qty: 1 }],
        print_status: { receipt: 'not_printed', kitchen: 'not_printed' },
      },
      {
        id: 2,
        order_no: 2,
        serial_no: 2,
        order_date: '2026-12-12',
        order_type: 'takeaway',
        status: 'cancelled',
        payment_method: 'cash',
        payment_status: 'paid',
        total: 500,
        items: [{ qty: 1 }],
        print_status: { receipt: 'not_printed', kitchen: 'not_printed' },
      },
    ]);

    render(
      <OrdersScreen
        onReprint={vi.fn()}
        onShowToast={vi.fn()}
        failedJobs={[]}
        onRefreshFailedJobs={vi.fn()}
        onOrdersSummaryChange={vi.fn()}
      />
    );

    expect(await screen.findByText('Kitchen not printed')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Print Receipt' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Print Kitchen Ticket' })).toHaveLength(1);
  });

  it('OrderDetailModal shows kitchen-not-printed hint in cancel dialog', async () => {
    mocks.getOrder.mockResolvedValue({
      id: 10,
      order_no: 10,
      order_type: 'takeaway',
      status: 'placed',
      payment_method: 'cash',
      payment_status: 'paid',
      subtotal: 500,
      discount: 0,
      tax_percent: 0,
      tax_amount: 0,
      service_charge: 0,
      delivery_charge: 0,
      total: 500,
      print_status: { receipt: 'printed', kitchen: 'not_printed' },
      print_jobs: [],
      items: [],
      created_at: '2026-12-12T10:00:00Z',
    });

    render(
      <OrderDetailModal
        orderId={10}
        onClose={vi.fn()}
        onOrderUpdated={vi.fn()}
        onReprint={vi.fn()}
      />
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Cancel Order' }));
    expect(
      screen.getByText(/Kitchen ticket kabhi print nahi hui — kitchen cancel slip nahi banegi/i)
    ).toBeInTheDocument();
  });

  it('SettingsPage sends auto_print as a JSON boolean in PUT /settings', async () => {
    mocks.getSettings.mockResolvedValueOnce({
      restaurant_name: 'Khan Dera',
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
    mocks.updateSettings.mockResolvedValueOnce({});

    render(
      <ToastProvider>
        <SettingsPage />
      </ToastProvider>
    );

    const autoPrintSwitch = await screen.findByRole('switch', {
      name: /Auto-print slips when an order is placed/i,
    });
    expect(autoPrintSwitch).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(autoPrintSwitch);
    expect(autoPrintSwitch).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(screen.getByRole('button', { name: /Save Settings/i }));
    await waitFor(() => expect(mocks.updateSettings).toHaveBeenCalledTimes(1));
    expect(mocks.updateSettings.mock.calls[0][0].auto_print).toBe(false);
  });
});
