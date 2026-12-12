import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { computeOrderPreviewTotals } from '../pages/pos/orderPricing.js';
import PosPage from '../pages/pos/PosPage.jsx';

const mocks = vi.hoisted(() => ({
  getPublicSettings: vi.fn(),
  getCustomers: vi.fn(),
  getMenu: vi.fn(),
  getOrders: vi.fn(),
  getFailedPrintJobs: vi.fn(),
}));

vi.mock('../api', () => ({
  getLocalDateString: () => '2026-12-11',
  api: {
    getAuthUser: () => ({ id: 2, name: 'Cashier', username: 'cashier', role: 'cashier' }),
    getPublicSettings: (...args) => mocks.getPublicSettings(...args),
    getCustomers: (...args) => mocks.getCustomers(...args),
    getMenu: (...args) => mocks.getMenu(...args),
    getOrders: (...args) => mocks.getOrders(...args),
    getFailedPrintJobs: (...args) => mocks.getFailedPrintJobs(...args),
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
          variants: [{ id: 101, variant_name: 'Full', price: 1000, is_available: true }],
        },
      ],
    },
  ],
  deals: [],
};

describe('computeOrderPreviewTotals', () => {
  it('excludes delivery charge for dine_in and includes tax 5, service 10, delivery 150 on delivery', () => {
    const dineIn = computeOrderPreviewTotals({
      subtotal: 1000,
      orderType: 'dine_in',
      taxPercent: 5,
      serviceChargePercent: 10,
      deliveryChargeRate: 150,
    });
    expect(dineIn.taxAmount).toBe(50);
    expect(dineIn.serviceCharge).toBe(100);
    expect(dineIn.deliveryCharge).toBe(0);
    expect(dineIn.total).toBe(1150);

    const delivery = computeOrderPreviewTotals({
      subtotal: 1000,
      orderType: 'delivery',
      taxPercent: 5,
      serviceChargePercent: 10,
      deliveryChargeRate: 150,
    });
    expect(delivery.taxAmount).toBe(50);
    expect(delivery.serviceCharge).toBe(0);
    expect(delivery.deliveryCharge).toBe(150);
    expect(delivery.total).toBe(1200);
  });
});

describe('POS cart preview with /settings/public for cashier', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.getPublicSettings.mockReset().mockResolvedValue({
      allow_credit: false,
      tax_percent: 5,
      service_charge_percent: 10,
      delivery_charge: 150,
    });
    mocks.getCustomers.mockReset().mockResolvedValue([]);
    mocks.getMenu.mockReset().mockResolvedValue(sampleMenu);
    mocks.getOrders.mockReset().mockResolvedValue([]);
    mocks.getFailedPrintJobs.mockReset().mockResolvedValue([]);
  });

  it('reads rates from /settings/public for cashier, computes tax/service/delivery & cash change', async () => {
    render(
      <MemoryRouter>
        <PosPage user={{ id: 2, name: 'Cashier', role: 'cashier' }} onLogout={vi.fn()} />
      </MemoryRouter>
    );

    const itemBtn = await screen.findByRole('button', { name: /Chicken Tikka/i });
    fireEvent.click(itemBtn);

    expect(await screen.findByText('Tax (5%)')).toBeInTheDocument();
    expect(screen.getByText('Service Charge (10%)')).toBeInTheDocument();
    expect(screen.queryByText('Delivery Charge')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Place Order · Rs 1,150/i })).toBeInTheDocument();

    const cashInput = screen.getByLabelText(/Amount Received/i);
    fireEvent.change(cashInput, { target: { value: '1500' } });
    expect(screen.getByText('Change to Return')).toBeInTheDocument();
    expect(screen.getByText('Rs 350')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delivery' }));
    expect(screen.getByText('Delivery Charge')).toBeInTheDocument();
    expect(screen.queryByText('Service Charge (10%)')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Place Order · Rs 1,200/i })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Amount Received/i)).not.toBeInTheDocument();
  });

  it('defaults missing /settings/public fields to 0', async () => {
    mocks.getPublicSettings.mockResolvedValue({ allow_credit: false });
    render(
      <MemoryRouter>
        <PosPage user={{ id: 2, name: 'Cashier', role: 'cashier' }} onLogout={vi.fn()} />
      </MemoryRouter>
    );

    const itemBtn = await screen.findByRole('button', { name: /Chicken Tikka/i });
    fireEvent.click(itemBtn);
    expect(await screen.findByRole('button', { name: /Place Order · Rs 1,000/i })).toBeInTheDocument();
  });
});
