import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PosPage from '../pages/pos/PosPage.jsx';
import OrderDetailModal from '../pages/pos/components/OrderDetailModal.jsx';

const mocks = vi.hoisted(() => ({
  authUser: { id: 1, name: 'Admin User', username: 'admin', role: 'admin' },
  getMenu: vi.fn(),
  getFailedPrintJobs: vi.fn(),
  getOrders: vi.fn(),
  getOrder: vi.fn(),
}));

vi.mock('../api', () => ({
  getLocalDateString: () => '2026-12-08',
  api: {
    isMock: true,
    getAuthUser: () => mocks.authUser,
    getMenu: (...args) => mocks.getMenu(...args),
    getFailedPrintJobs: (...args) => mocks.getFailedPrintJobs(...args),
    getOrders: (...args) => mocks.getOrders(...args),
    getOrder: (...args) => mocks.getOrder(...args),
  },
}));

describe('PosPage Admin panel button & OrderDetailModal Online support', () => {
  beforeEach(() => {
    mocks.getMenu.mockResolvedValue({ categories: [], deals: [] });
    mocks.getFailedPrintJobs.mockResolvedValue([]);
    mocks.getOrders.mockResolvedValue([]);
  });

  it('shows Admin panel link to /admin only for admin users', async () => {
    mocks.authUser = { id: 1, name: 'Admin User', username: 'admin', role: 'admin' };
    const { rerender } = render(
      <MemoryRouter>
        <PosPage user={mocks.authUser} onLogout={vi.fn()} />
      </MemoryRouter>
    );

    const adminLink = await screen.findByRole('link', { name: 'Admin panel' });
    expect(adminLink).toHaveAttribute('href', '/admin');

    mocks.authUser = { id: 2, name: 'Rabia', username: 'rabia', role: 'cashier' };
    rerender(
      <MemoryRouter>
        <PosPage user={mocks.authUser} onLogout={vi.fn()} />
      </MemoryRouter>
    );

    expect(screen.queryByRole('link', { name: 'Admin panel' })).not.toBeInTheDocument();
  });

  it('OrderDetailModal renders Online payment status and Online payment option', async () => {
    mocks.authUser = { id: 1, name: 'Admin User', username: 'admin', role: 'admin' };
    mocks.getOrder.mockResolvedValue({
      id: 115,
      order_no: 9,
      serial_no: 9,
      order_type: 'delivery',
      status: 'completed',
      subtotal: 1400,
      discount: 0,
      tax_amount: 0,
      service_charge: 0,
      delivery_charge: 0,
      total: 1400,
      amount_received: null,
      payment_method: 'online',
      payment_status: 'paid',
      created_at: '2026-12-08T10:00:00.000Z',
      items: [],
      print_jobs: [],
    });

    render(
      <OrderDetailModal
        orderId={115}
        onClose={vi.fn()}
        onOrderUpdated={vi.fn()}
        onReprint={vi.fn()}
        onRepeatOrder={vi.fn()}
        reprintingKey={null}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Paid (ONLINE)')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Online' })).toBeInTheDocument();
    expect(screen.queryByText('Cash Received')).not.toBeInTheDocument();
  });

  it('selecting Delivery defaults payment to Online, and choosing Cash afterwards sticks', async () => {
    mocks.authUser = { id: 2, name: 'Rabia', username: 'rabia', role: 'cashier' };
    render(
      <MemoryRouter>
        <PosPage user={mocks.authUser} onLogout={vi.fn()} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Delivery' })).toBeInTheDocument();
    });

    const cashBtn = screen.getByRole('button', { name: 'Cash' });
    const onlineBtn = screen.getByRole('button', { name: 'Online' });
    expect(cashBtn.className).toContain('text-[#EA580C]');
    expect(onlineBtn.className).not.toContain('text-[#EA580C]');
    expect(screen.getByLabelText(/Amount Received/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delivery' }));
    expect(onlineBtn.className).toContain('text-[#EA580C]');
    expect(cashBtn.className).not.toContain('text-[#EA580C]');
    expect(screen.queryByLabelText(/Amount Received/i)).not.toBeInTheDocument();

    fireEvent.click(cashBtn);
    expect(cashBtn.className).toContain('text-[#EA580C]');
    expect(screen.getByLabelText(/Amount Received/i)).toBeInTheDocument();

    // Switching back to Dine-in does not override cashier's manual Cash selection
    fireEvent.click(screen.getByRole('button', { name: 'Dine-in' }));
    expect(cashBtn.className).toContain('text-[#EA580C]');
  });
});
