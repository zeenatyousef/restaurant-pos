import { useState } from 'react';
import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { containsUnprintableScript } from '../components/format.js';
import CartPanel from '../pages/pos/components/CartPanel.jsx';

describe('containsUnprintableScript', () => {
  it('returns true for Urdu/Arabic script characters', () => {
    expect(containsUnprintableScript('بنا پیاز')).toBe(true);
    expect(containsUnprintableScript('extra چٹنی')).toBe(true);
    expect(containsUnprintableScript('\u0600')).toBe(true);
    expect(containsUnprintableScript('\u0750')).toBe(true);
    expect(containsUnprintableScript('\u08A0')).toBe(true);
    expect(containsUnprintableScript('\uFB50')).toBe(true);
    expect(containsUnprintableScript('\uFE70')).toBe(true);
  });

  it('returns false for Roman Urdu, English, digits, and empty values', () => {
    expect(containsUnprintableScript('bina pyaz ke, extra chutni')).toBe(false);
    expect(containsUnprintableScript('No onion, extra spicy')).toBe(false);
    expect(containsUnprintableScript('Table 12 - 0300-1234567')).toBe(false);
    expect(containsUnprintableScript('')).toBe(false);
    expect(containsUnprintableScript(null)).toBe(false);
    expect(containsUnprintableScript(undefined)).toBe(false);
  });
});

function CartPanelHarness() {
  const [notes, setNotes] = useState('');
  return (
    <CartPanel
      items={[
        {
          key: 'v-1',
          variant_id: 1,
          item_name: 'Zinger Burger',
          variant_name: 'Regular',
          unit_price: 350,
          qty: 1,
          notes,
        },
      ]}
      subtotal={350}
      total={350}
      orderType="takeaway"
      onOrderTypeChange={() => {}}
      tableNo=""
      onTableNoChange={() => {}}
      customerPhone=""
      onCustomerPhoneChange={() => {}}
      customerName=""
      onCustomerNameChange={() => {}}
      deliveryAddress=""
      onDeliveryAddressChange={() => {}}
      paymentMethod="cash"
      onPaymentMethodChange={() => {}}
      cashReceived=""
      onCashReceivedChange={() => {}}
      heldOrders={[]}
      onHoldOrder={() => {}}
      onRestoreHeldOrder={() => {}}
      onDiscardHeldOrder={() => {}}
      validationError=""
      isOrderValid={true}
      submitting={false}
      isOffline={false}
      onUpdateQty={() => {}}
      onRemove={() => {}}
      onUpdateNotes={(_, next) => setNotes(next)}
      onClear={() => {}}
      onPlaceOrder={() => {}}
    />
  );
}

describe('CartPanel Roman Urdu hint and Urdu script warning', () => {
  it('shows the hint and toggles the amber warning without blocking Place Order', () => {
    render(<CartPanelHarness />);

    expect(
      screen.getByText('Roman Urdu ya English mein likhein (Urdu script print nahi hoti)')
    ).toBeInTheDocument();

    const noteInput = screen.getByPlaceholderText('Add note (e.g. no onion)');
    const warningText = 'Urdu script print nahi hogi. Roman Urdu ya English mein likhein.';
    expect(screen.queryByText(warningText)).not.toBeInTheDocument();

    fireEvent.change(noteInput, { target: { value: 'بنا پیاز' } });
    expect(screen.getByText(warningText)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Place Order/i })).toBeEnabled();

    fireEvent.change(noteInput, { target: { value: 'bina pyaz' } });
    expect(screen.queryByText(warningText)).not.toBeInTheDocument();
  });
});
