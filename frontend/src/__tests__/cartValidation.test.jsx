import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CartPanel from '../pages/pos/components/CartPanel.jsx';
import OrderConfirmModal from '../pages/pos/components/OrderConfirmModal.jsx';

const sampleItems = [
  {
    key: 'v:1',
    type: 'variant',
    variant_id: 1,
    name_en: 'Tikka Pizza',
    variant_name: 'S',
    unit_price: 550,
    qty: 2,
    notes: '',
  },
  {
    key: 'd:1',
    type: 'deal',
    deal_id: 1,
    name_en: 'Family Deal',
    variant_name: null,
    unit_price: 1500,
    qty: 1,
    notes: 'Extra ketchup',
  },
];

function makeCartProps(overrides = {}) {
  return {
    items: sampleItems,
    subtotal: 2600,
    total: 2600,
    orderType: 'dine_in',
    onOrderTypeChange: vi.fn(),
    tableNo: '5',
    onTableNoChange: vi.fn(),
    customerPhone: '',
    onCustomerPhoneChange: vi.fn(),
    customerName: '',
    onCustomerNameChange: vi.fn(),
    deliveryAddress: '',
    onDeliveryAddressChange: vi.fn(),
    paymentMethod: 'cash',
    onPaymentMethodChange: vi.fn(),
    cashReceived: '',
    onCashReceivedChange: vi.fn(),
    heldOrders: [],
    onHoldOrder: vi.fn(),
    onRestoreHeldOrder: vi.fn(),
    onDiscardHeldOrder: vi.fn(),
    validationError: '',
    isOrderValid: true,
    submitting: false,
    isOffline: false,
    onPlaceOrder: vi.fn(),
    onIncrement: vi.fn(),
    onDecrement: vi.fn(),
    onRemove: vi.fn(),
    onUpdateNotes: vi.fn(),
    onClear: vi.fn(),
    ...overrides,
  };
}

describe('CartPanel & OrderConfirmModal total / validation logic', () => {
  it('displays line totals, item count badge, subtotal, and total correctly', () => {
    render(<CartPanel {...makeCartProps()} />);

    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('Rs 1,100')).toBeInTheDocument();
    expect(screen.getByText('Rs 1,500')).toBeInTheDocument();
    expect(screen.getAllByText('Rs 2,600').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('button', { name: /Place Order · Rs 2,600/i })).toBeEnabled();
  });

  it('disables Place Order when isOrderValid is false or offline, and shows validationError alert', () => {
    const { rerender } = render(
      <CartPanel
        {...makeCartProps({
          isOrderValid: false,
          tableNo: '',
          validationError: 'Table number is required for dine-in orders.',
        })}
      />
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Table number is required for dine-in orders.'
    );
    expect(screen.getByRole('button', { name: /Place Order/i })).toBeDisabled();

    rerender(<CartPanel {...makeCartProps({ isOrderValid: true, isOffline: true })} />);
    expect(screen.getByRole('button', { name: /Offline/i })).toBeDisabled();
  });

  it('computes cash change to return and short-by amounts accurately', () => {
    const { rerender } = render(
      <CartPanel {...makeCartProps({ cashReceived: '3000' })} />
    );
    expect(screen.getByText(/Change to Return/i)).toBeInTheDocument();
    expect(screen.getByText('Rs 400')).toBeInTheDocument();

    rerender(<CartPanel {...makeCartProps({ cashReceived: '2000' })} />);
    expect(screen.getByText(/Short by/i)).toBeInTheDocument();
    expect(screen.getByText('Rs 600')).toBeInTheDocument();
  });

  it('renders delivery fields (optional name, required phone & address) and updates handlers', async () => {
    const user = userEvent.setup();
    const onCustomerNameChange = vi.fn();
    const onCustomerPhoneChange = vi.fn();
    const onDeliveryAddressChange = vi.fn();

    render(
      <CartPanel
        {...makeCartProps({
          orderType: 'delivery',
          onCustomerNameChange,
          onCustomerPhoneChange,
          onDeliveryAddressChange,
        })}
      />
    );

    expect(screen.getByLabelText(/Customer Name/i)).toHaveAttribute(
      'placeholder',
      'Optional (Roman Urdu / English)'
    );
    await user.type(screen.getByLabelText(/Customer Phone/i), '0300');
    await user.type(screen.getByLabelText(/Delivery Address/i), 'Main St');

    expect(onCustomerPhoneChange).toHaveBeenCalled();
    expect(onDeliveryAddressChange).toHaveBeenCalled();
  });

  it('OrderConfirmModal shows cash summary and change when cash received covers total', () => {
    render(
      <OrderConfirmModal
        open={true}
        items={sampleItems}
        orderType="dine_in"
        tableNo="5"
        customerPhone=""
        deliveryAddress=""
        paymentMethod="cash"
        subtotal={2600}
        total={2600}
        cashReceived="3000"
        submitting={false}
        onBack={vi.fn()}
        onConfirm={vi.fn()}
      />
    );

    expect(screen.getByText(/Cash Received: Rs 3,000/i)).toBeInTheDocument();
    expect(screen.getByText(/Change: Rs 400/i)).toBeInTheDocument();
  });

  it('supports Online payment option and hides Amount Received for online and card', async () => {
    const user = userEvent.setup();
    const onPaymentMethodChange = vi.fn();
    const { rerender } = render(
      <CartPanel
        {...makeCartProps({
          paymentMethod: 'cash',
          cashReceived: '3000',
          onPaymentMethodChange,
        })}
      />
    );

    expect(screen.getByRole('button', { name: 'Cash' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Card' })).toBeInTheDocument();
    const onlineBtn = screen.getByRole('button', { name: 'Online' });
    expect(onlineBtn).toBeInTheDocument();
    expect(screen.getByLabelText(/Amount Received/i)).toBeInTheDocument();

    await user.click(onlineBtn);
    expect(onPaymentMethodChange).toHaveBeenCalledWith('online');

    rerender(<CartPanel {...makeCartProps({ paymentMethod: 'online', cashReceived: '3000' })} />);
    expect(screen.queryByLabelText(/Amount Received/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Change to Return/i)).not.toBeInTheDocument();

    rerender(<CartPanel {...makeCartProps({ paymentMethod: 'card', cashReceived: '3000' })} />);
    expect(screen.queryByLabelText(/Amount Received/i)).not.toBeInTheDocument();
  });

  it('OrderConfirmModal displays online payment method without cash summary', () => {
    render(
      <OrderConfirmModal
        open={true}
        items={sampleItems}
        orderType="dine_in"
        tableNo="5"
        customerPhone=""
        deliveryAddress=""
        paymentMethod="online"
        subtotal={2600}
        total={2600}
        cashReceived="3000"
        submitting={false}
        onBack={vi.fn()}
        onConfirm={vi.fn()}
      />
    );

    expect(screen.getByText('online')).toBeInTheDocument();
    expect(screen.queryByText(/Cash Received:/i)).not.toBeInTheDocument();
  });
});
