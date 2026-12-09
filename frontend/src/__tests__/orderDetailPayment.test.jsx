import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import OrderDetailModal from '../pages/pos/components/OrderDetailModal.jsx';

const mocks = vi.hoisted(() => ({
  authUser: { id: 2, name: 'Rabia', username: 'rabia', role: 'cashier' },
  getOrder: vi.fn(),
  updateOrderPayment: vi.fn(),
}));

vi.mock('../api', () => ({
  api: {
    getAuthUser: () => mocks.authUser,
    getOrder: (...args) => mocks.getOrder(...args),
    updateOrderPayment: (...args) => mocks.updateOrderPayment(...args),
  },
}));

const paidOrder = {
  id: 201,
  order_no: 5,
  serial_no: 15,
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
  amount_received: 500,
  items: [],
  print_jobs: [],
  created_at: '2026-12-09T10:00:00Z',
  order_date: '2026-12-09',
};

const unpaidOrder = {
  ...paidOrder,
  id: 202,
  order_no: 6,
  payment_method: null,
  payment_status: 'unpaid',
  amount_received: null,
};

describe('OrderDetailModal payment controls (cashier vs admin)', () => {
  beforeEach(() => {
    mocks.getOrder.mockReset();
    mocks.updateOrderPayment.mockReset();
  });

  it('allows cashier to mark an unpaid order as paid, but hides edit controls on a paid order', async () => {
    mocks.authUser = { id: 2, name: 'Rabia', username: 'rabia', role: 'cashier' };
    mocks.getOrder.mockResolvedValueOnce(unpaidOrder);

    const { rerender } = render(
      <OrderDetailModal
        orderId={202}
        onClose={vi.fn()}
        onOrderUpdated={vi.fn()}
        onReprint={vi.fn()}
      />
    );

    expect(await screen.findByRole('button', { name: 'Mark Paid' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Card' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark Unpaid' })).not.toBeInTheDocument();

    mocks.getOrder.mockResolvedValueOnce(paidOrder);
    rerender(
      <OrderDetailModal
        orderId={201}
        onClose={vi.fn()}
        onOrderUpdated={vi.fn()}
        onReprint={vi.fn()}
      />
    );

    expect(await screen.findByText('Paid (CASH)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Update Payment' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark Unpaid' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Card' })).not.toBeInTheDocument();
  });

  it('allows admin to update payment method or mark unpaid on a paid order, and shows 403/400 errors clearly', async () => {
    mocks.authUser = { id: 1, name: 'Admin', username: 'admin', role: 'admin' };
    mocks.getOrder.mockResolvedValueOnce(paidOrder);
    const err403 = Object.assign(new Error('Only admin can change paid orders'), { status: 403 });
    mocks.updateOrderPayment.mockRejectedValueOnce(err403);

    render(
      <OrderDetailModal
        orderId={201}
        onClose={vi.fn()}
        onOrderUpdated={vi.fn()}
        onReprint={vi.fn()}
      />
    );

    expect(await screen.findByRole('button', { name: 'Update Payment' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark Unpaid' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Card' }));
    fireEvent.click(screen.getByRole('button', { name: 'Update Payment' }));

    await waitFor(() => {
      expect(screen.getByText('Only admin can change paid orders')).toBeInTheDocument();
    });
  });
});
