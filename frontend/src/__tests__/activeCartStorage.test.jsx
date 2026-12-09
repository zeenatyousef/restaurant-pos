import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  ACTIVE_CART_MAX_AGE_MS,
  clearActiveCart,
  getActiveCartStorageKey,
  loadActiveCart,
  reconcileActiveCartWithMenu,
  saveActiveCart,
} from '../pages/pos/activeCartStorage.js';
import PosPage from '../pages/pos/PosPage.jsx';

const mocks = vi.hoisted(() => ({
  authUser: { id: 2, name: 'Rabia', username: 'rabia', role: 'cashier' },
  getMenu: vi.fn(),
  getFailedPrintJobs: vi.fn(),
  getOrders: vi.fn(),
  createOrder: vi.fn(),
  getOrder: vi.fn(),
}));

vi.mock('../api', () => ({
  getLocalDateString: () => '2026-12-09',
  api: {
    isMock: true,
    getAuthUser: () => mocks.authUser,
    getMenu: (...args) => mocks.getMenu(...args),
    getFailedPrintJobs: (...args) => mocks.getFailedPrintJobs(...args),
    getOrders: (...args) => mocks.getOrders(...args),
    createOrder: (...args) => mocks.createOrder(...args),
    getOrder: (...args) => mocks.getOrder(...args),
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
          name_en: 'Tikka',
          name_ur: null,
          is_available: true,
          is_archived: false,
          variants: [
            { id: 101, variant_name: 'Full', price: 650, is_available: true },
          ],
        },
        {
          id: 11,
          name_en: 'Archived Kabab',
          name_ur: null,
          is_available: true,
          is_archived: true,
          variants: [
            { id: 102, variant_name: 'Regular', price: 400, is_available: true },
          ],
        },
      ],
    },
  ],
  deals: [],
};

describe('activeCartStorage', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.authUser = { id: 2, name: 'Rabia', username: 'rabia', role: 'cashier' };
    mocks.getMenu.mockResolvedValue(sampleMenu);
    mocks.getFailedPrintJobs.mockResolvedValue([]);
    mocks.getOrders.mockResolvedValue([]);
    mocks.createOrder.mockResolvedValue({
      id: 500,
      order_no: 1,
      serial_no: 1,
      total: 1300,
      items: [],
      print_jobs: [{ id: 1, status: 'printed' }],
    });
    mocks.getOrder.mockResolvedValue({
      id: 500,
      order_no: 1,
      serial_no: 1,
      total: 1300,
      items: [],
      print_jobs: [{ id: 1, status: 'printed' }],
    });
  });

  it('restores active cart for the same user within 12 hours using current menu prices', () => {
    const user = { id: 2 };
    const now = 1_700_000_000_000;
    saveActiveCart(
      user,
      {
        items: [{ type: 'variant', variant_id: 101, qty: 2, notes: 'spicy' }],
        orderType: 'delivery',
        tableNo: '',
        customerName: 'Ali',
        customerPhone: '03001234567',
        deliveryAddress: 'Main Road',
        paymentMethod: 'online',
      },
      localStorage,
      now
    );

    const raw = JSON.parse(localStorage.getItem(getActiveCartStorageKey(user)));
    expect(raw.items[0].unit_price).toBeUndefined();

    const loaded = loadActiveCart(user, localStorage, now + 60_000);
    expect(loaded).not.toBeNull();
    const reconciled = reconcileActiveCartWithMenu(loaded, sampleMenu);
    expect(reconciled.droppedCount).toBe(0);
    expect(reconciled.items).toHaveLength(1);
    expect(reconciled.items[0].unit_price).toBe(650);
    expect(reconciled.items[0].qty).toBe(2);
    expect(reconciled.items[0].notes).toBe('spicy');
    expect(reconciled.orderType).toBe('delivery');
    expect(reconciled.customerName).toBe('Ali');
  });

  it('does not restore active cart for another user or when older than 12 hours', () => {
    const now = 1_700_000_000_000;
    saveActiveCart(
      { id: 2 },
      { items: [{ type: 'variant', variant_id: 101, qty: 1, notes: '' }], orderType: 'takeaway' },
      localStorage,
      now
    );

    expect(loadActiveCart({ id: 99 }, localStorage, now + 1000)).toBeNull();
    expect(loadActiveCart({ id: 2 }, localStorage, now + ACTIVE_CART_MAX_AGE_MS + 1)).toBeNull();
  });

  it('drops archived items during restore and notifies the cashier', async () => {
    const user = { id: 2, name: 'Rabia', username: 'rabia', role: 'cashier' };
    saveActiveCart(user, {
      items: [
        { type: 'variant', variant_id: 101, qty: 1, notes: '' },
        { type: 'variant', variant_id: 102, qty: 1, notes: '' },
      ],
      orderType: 'takeaway',
      paymentMethod: 'cash',
    });

    render(
      <MemoryRouter>
        <PosPage user={user} onLogout={vi.fn()} />
      </MemoryRouter>
    );

    expect(await screen.findByText(/1 unavailable item removed from restored cart/i)).toBeInTheDocument();
    expect((await screen.findAllByText('Tikka')).length).toBeGreaterThanOrEqual(2);
  });

  it('clears persisted active cart after placing an order', async () => {
    const user = { id: 2, name: 'Rabia', username: 'rabia', role: 'cashier' };
    saveActiveCart(user, {
      items: [{ type: 'variant', variant_id: 101, qty: 2, notes: '' }],
      orderType: 'takeaway',
      paymentMethod: 'cash',
    });

    render(
      <MemoryRouter>
        <PosPage user={user} onLogout={vi.fn()} />
      </MemoryRouter>
    );

    await screen.findAllByText('Tikka');
    fireEvent.click(screen.getByRole('button', { name: /Place Order/i }));
    const confirmBtn = await screen.findByRole('button', { name: /Confirm/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mocks.createOrder).toHaveBeenCalledTimes(1);
    });
    expect(localStorage.getItem(getActiveCartStorageKey(user))).toBeNull();
    clearActiveCart(user);
  });
});
