import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { computeOrderPreviewTotals } from '../pages/pos/orderPricing.js';
import PosPage from '../pages/pos/PosPage.jsx';

const mocks = vi.hoisted(() => ({
  getSettings: vi.fn(),
  getMenu: vi.fn(),
  getOrders: vi.fn(),
  getFailedPrintJobs: vi.fn(),
}));

vi.mock('../api', () => ({
  getLocalDateString: () => '2026-12-11',
  api: {
    getAuthUser: () => ({ id: 1, name: 'Admin', username: 'admin', role: 'admin' }),
    getSettings: (...args) => mocks.getSettings(...args),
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
  it('excludes delivery charge for dine_in and takeaway, includes it for delivery with tax', () => {
    const dineIn = computeOrderPreviewTotals({
      subtotal: 1000,
      orderType: 'dine_in',
      taxPercent: 10,
      serviceChargePercent: 5,
      deliveryChargeRate: 150,
    });
    expect(dineIn.taxAmount).toBe(100);
    expect(dineIn.serviceCharge).toBe(50);
    expect(dineIn.deliveryCharge).toBe(0);
    expect(dineIn.total).toBe(1150);

    const delivery = computeOrderPreviewTotals({
      subtotal: 1000,
      orderType: 'delivery',
      taxPercent: 10,
      serviceChargePercent: 5,
      deliveryChargeRate: 150,
    });
    expect(delivery.taxAmount).toBe(100);
    expect(delivery.serviceCharge).toBe(50);
    expect(delivery.deliveryCharge).toBe(150);
    expect(delivery.total).toBe(1300);
  });
});

describe('POS cart preview with delivery charge and tax', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.getSettings.mockReset().mockResolvedValue({
      tax_percent: '10',
      service_charge_percent: '5',
      delivery_charge: '150',
    });
    mocks.getMenu.mockReset().mockResolvedValue(sampleMenu);
    mocks.getOrders.mockReset().mockResolvedValue([]);
    mocks.getFailedPrintJobs.mockReset().mockResolvedValue([]);
  });

  it('shows tax, service charge, and delivery charge only on Delivery, defaulting Delivery to Online with updated total', async () => {
    render(
      <MemoryRouter>
        <PosPage user={{ id: 1, name: 'Admin', role: 'admin' }} onLogout={vi.fn()} />
      </MemoryRouter>
    );

    const itemBtn = await screen.findByRole('button', { name: /Chicken Tikka/i });
    fireEvent.click(itemBtn);

    // Dine-in: Subtotal 1,000, Tax 100, Service 50, no Delivery Charge, Total 1,150
    expect(await screen.findByText('Tax (10%)')).toBeInTheDocument();
    expect(screen.getByText('Service Charge (5%)')).toBeInTheDocument();
    expect(screen.queryByText('Delivery Charge')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Place Order · Rs 1,150/i })).toBeInTheDocument();

    // Cash change uses total 1,150
    const cashInput = screen.getByLabelText(/Amount Received/i);
    fireEvent.change(cashInput, { target: { value: '1500' } });
    expect(screen.getByText('Change to Return')).toBeInTheDocument();
    expect(screen.getByText('Rs 350')).toBeInTheDocument();

    // Switch to Delivery: defaults to Online and adds Delivery Charge Rs 150 -> Total Rs 1,300
    fireEvent.click(screen.getByRole('button', { name: 'Delivery' }));
    expect(screen.getByText('Delivery Charge')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Place Order · Rs 1,300/i })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Amount Received/i)).not.toBeInTheDocument();
  });
});
