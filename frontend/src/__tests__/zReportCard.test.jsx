import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import ZReportCard, { normalizeZReport } from '../components/ZReportCard.jsx';

describe('ZReportCard & normalizeZReport', () => {
  it('shows cash sales gross, cash refunds deducted from drawer, and card refunds separately', () => {
    render(
      <ZReportCard
        report={{
          openingCash: 1000,
          salesTotal: 0,
          cashSalesGross: 500,
          cardSales: 0,
          cashRefunds: 500,
          cardRefunds: 800,
          expectedCash: 1000,
          closingCash: 1000,
          variance: 0,
          ordersCount: 0,
          cancelledCount: 2,
        }}
      />
    );

    expect(screen.getByTestId('zreport-opening-cash')).toHaveTextContent('Rs 1,000');
    expect(screen.getByTestId('zreport-sales-total')).toHaveTextContent('Rs 0');
    expect(screen.getByTestId('zreport-cash-sales-gross')).toHaveTextContent('Rs 500');
    expect(screen.getByTestId('zreport-cash-refunds')).toHaveTextContent('-Rs 500');
    expect(screen.getByTestId('zreport-card-refunds')).toHaveTextContent('Rs 800');
    expect(screen.getByTestId('zreport-expected-cash')).toHaveTextContent('Rs 1,000');
    expect(screen.getByTestId('zreport-variance')).toHaveTextContent('Rs 0');
  });

  it('tracks online sales and online refunds without adding or deducting from cash drawer', () => {
    render(
      <ZReportCard
        report={{
          openingCash: 1000,
          salesTotal: 3400,
          cashSalesGross: 2000,
          cardSales: 0,
          onlineSales: 1400,
          cashRefunds: 0,
          cardRefunds: 0,
          onlineRefunds: 500,
          expectedCash: 3000,
          ordersCount: 2,
          cancelledCount: 1,
        }}
      />
    );

    expect(screen.getByTestId('zreport-online-sales')).toHaveTextContent('Rs 1,400');
    expect(screen.getByTestId('zreport-online-refunds')).toHaveTextContent('Rs 500');
    expect(screen.getByTestId('zreport-expected-cash')).toHaveTextContent('Rs 3,000');
  });

  it('normalizes snake_case shift payload from GET /shifts including summary fallback', () => {
    const normalized = normalizeZReport({
      id: 4,
      opening_cash: '2000.00',
      sales_total: '1500.00',
      cash_sales: '2000.00',
      card_sales: '0.00',
      refunds_total: '500.00',
      summary: {
        cashSalesGross: 2000,
        cashRefunds: 500,
        cardRefunds: 300,
        expectedCash: 3500,
      },
      orders_count: 3,
      cancelled_count: 1,
    });

    expect(normalized.cashSalesGross).toBe(2000);
    expect(normalized.cashRefunds).toBe(500);
    expect(normalized.cardRefunds).toBe(300);
    expect(normalized.expectedCash).toBe(3500);
  });

  it('prefers live camelCase summary over stale snake_case "0.00" defaults on open-shift preview', () => {
    const openShiftRow = {
      id: 7,
      status: 'open',
      opening_cash: '1000.00',
      closing_cash: null,
      sales_total: '0.00',
      cash_sales: '0.00',
      card_sales: '0.00',
      online_sales: '0.00',
      refunds_total: '0.00',
      discounts_total: '0.00',
      orders_count: 0,
      cancelled_count: 0,
      expected_cash: '0.00',
      variance: null,
      summary: null,
    };
    const liveSummary = {
      openingCash: 1000,
      salesTotal: 2650,
      cashSalesGross: 1200,
      cardSales: 900,
      onlineSales: 550,
      cashRefunds: 200,
      cardRefunds: 150,
      onlineRefunds: 100,
      discountsTotal: 50,
      ordersCount: 4,
      cancelledCount: 2,
      expectedCash: 2000,
    };

    render(<ZReportCard title="Current Open Shift #7" report={{ ...openShiftRow, ...liveSummary }} />);

    expect(screen.getByText('4 active · 2 cancelled')).toBeInTheDocument();
    expect(screen.getByTestId('zreport-opening-cash')).toHaveTextContent('Rs 1,000');
    expect(screen.getByTestId('zreport-sales-total')).toHaveTextContent('Rs 2,650');
    expect(screen.getByTestId('zreport-cash-sales-gross')).toHaveTextContent('Rs 1,200');
    expect(screen.getByTestId('zreport-card-sales')).toHaveTextContent('Rs 900');
    expect(screen.getByTestId('zreport-online-sales')).toHaveTextContent('Rs 550');
    expect(screen.getByTestId('zreport-cash-refunds')).toHaveTextContent('-Rs 200');
    expect(screen.getByTestId('zreport-card-refunds')).toHaveTextContent('Rs 150');
    expect(screen.getByTestId('zreport-online-refunds')).toHaveTextContent('Rs 100');
    expect(screen.getByTestId('zreport-expected-cash')).toHaveTextContent('Rs 2,000');
    expect(screen.queryByTestId('zreport-closing-cash')).not.toBeInTheDocument();
  });

  it('reads stored snake_case values and nested refunds for closed shifts from API', () => {
    const closedShift = {
      id: 8,
      status: 'closed',
      opening_cash: '1000.00',
      closing_cash: '2000.00',
      sales_total: '2650.00',
      cash_sales: '1200.00',
      card_sales: '900.00',
      online_sales: '550.00',
      refunds_total: '200.00',
      discounts_total: '0.00',
      orders_count: 4,
      cancelled_count: 2,
      expected_cash: '2000.00',
      variance: '0.00',
      summary: {
        cashSalesGross: 1200,
        cashRefunds: 200,
        cardRefunds: 150,
        onlineRefunds: 100,
      },
    };

    const normalized = normalizeZReport(closedShift);
    expect(normalized.openingCash).toBe(1000);
    expect(normalized.closingCash).toBe(2000);
    expect(normalized.salesTotal).toBe(2650);
    expect(normalized.cashSalesGross).toBe(1200);
    expect(normalized.cardSales).toBe(900);
    expect(normalized.onlineSales).toBe(550);
    expect(normalized.cashRefunds).toBe(200);
    expect(normalized.cardRefunds).toBe(150);
    expect(normalized.onlineRefunds).toBe(100);
    expect(normalized.expectedCash).toBe(2000);
    expect(normalized.variance).toBe(0);
    expect(normalized.ordersCount).toBe(4);
    expect(normalized.cancelledCount).toBe(2);
  });
});
