import fs from 'node:fs';
import { test, expect } from '@playwright/test';

const mockUsers = JSON.parse(
  fs.readFileSync(new URL('../src/mock/users.json', import.meta.url), 'utf8')
);

function getMockUserByRole(role) {
  const user = mockUsers.find((u) => u.role === role && u.is_active);
  if (!user) throw new Error(`No active mock user found for role: ${role}`);
  return {
    username: user.username,
    password: user.role === 'admin' ? 'admin123' : 'cashier123',
  };
}

const CASHIER = getMockUserByRole('cashier');
const ADMIN = getMockUserByRole('admin');

let consoleErrors = [];
let pageErrors = [];
let failedUrls = [];

test.beforeEach(({ page }) => {
  consoleErrors = [];
  pageErrors = [];
  failedUrls = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const loc = msg.location()?.url;
      consoleErrors.push(loc ? `${msg.text()} [${loc}]` : msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) {
      failedUrls.push(`${res.status()} ${res.url()}`);
    }
  });
});

test.afterEach(() => {
  expect(pageErrors, `Uncaught page errors: ${pageErrors.join(' | ')}`).toEqual([]);
  expect(
    consoleErrors,
    `Console errors: ${consoleErrors.join(' | ')} (failed URLs: ${failedUrls.join(' | ')})`
  ).toEqual([]);
});

function getCart(page) {
  return page.getByRole('complementary').filter({ hasText: 'Current Order' });
}

async function signIn(page, { username, password }) {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign In' }).click();
}

async function addTikkaPizzaSmallToCart(page) {
  await expect(page.getByRole('heading', { name: 'Tikka Pizza' })).toBeVisible();
  await page.getByRole('heading', { name: 'Tikka Pizza' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: /^S\b/ }).click();
}

test.describe('Cashier POS flow (mock mode)', () => {
  test('cashier login opens /pos; wrong password shows an error', async ({ page }) => {
    await signIn(page, { username: CASHIER.username, password: 'wrong-password' });
    await expect(page.getByRole('alert')).toContainText(/invalid username or password/i);
    await expect(page).toHaveURL(/\/login$/);

    await signIn(page, CASHIER);
    await expect(page).toHaveURL(/\/pos$/);
    await expect(page.getByRole('heading', { name: 'Khan Dera POS' })).toBeVisible();
  });

  test('admin login opens /admin; cashier opening /admin is sent back to /pos', async ({
    page,
  }) => {
    await signIn(page, CASHIER);
    await expect(page).toHaveURL(/\/pos$/);

    await page.goto('/admin');
    await expect(page).toHaveURL(/\/pos$/);

    await page.getByRole('button', { name: /Logout/i }).click();
    await expect(page).toHaveURL(/\/login$/);

    await signIn(page, ADMIN);
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole('heading', { name: 'Khan Dera Admin' })).toBeVisible();
  });

  test('menu loads and items show; add an item to the cart and the total updates', async ({
    page,
  }) => {
    await signIn(page, CASHIER);
    await expect(page).toHaveURL(/\/pos$/);

    await addTikkaPizzaSmallToCart(page);

    const cart = getCart(page);
    await expect(cart).toContainText('Tikka Pizza');
    await expect(cart).toContainText('Rs 550');
    await expect(cart.getByRole('button', { name: /Place Order · Rs 550/i })).toBeVisible();
  });

  test('dine-in order without a table number keeps Place Order disabled', async ({ page }) => {
    await signIn(page, CASHIER);
    await addTikkaPizzaSmallToCart(page);

    const cart = getCart(page);
    await cart.getByRole('button', { name: 'Dine-in' }).click();

    const placeOrderBtn = cart.getByRole('button', { name: /Place Order/i });
    await expect(placeOrderBtn).toBeDisabled();
  });

  test('delivery order without phone or address is blocked; with both (and optional customer name) it can be placed', async ({
    page,
  }) => {
    await signIn(page, CASHIER);
    await addTikkaPizzaSmallToCart(page);

    const cart = getCart(page);
    await cart.getByRole('button', { name: 'Delivery' }).click();

    const placeOrderBtn = cart.getByRole('button', { name: /Place Order/i });
    await expect(placeOrderBtn).toBeDisabled();

    await cart.getByLabel(/Customer Phone/i).fill('03001234567');
    await expect(placeOrderBtn).toBeDisabled();

    await cart.getByLabel(/Customer Name/i).fill('Ayesha Khan');
    await cart.getByLabel(/Delivery Address/i).fill('House 12, Gulberg');
    await expect(placeOrderBtn).toBeEnabled();

    await placeOrderBtn.click();
    const reviewDialog = page.getByRole('dialog');
    await expect(reviewDialog).toBeVisible();
    await reviewDialog.getByRole('button', { name: /Confirm & Place Order/i }).click();

    const successDialog = page.getByRole('dialog');
    await expect(successDialog).toContainText(/Order #.* placed/i);
    await expect(successDialog).toContainText(/Receipt and kitchen slip printed/i);
    await successDialog.getByRole('button', { name: /^OK$/i }).click();
  });

  test('placing an order shows the confirmation and the order appears in the orders list', async ({
    page,
  }) => {
    await signIn(page, CASHIER);
    await addTikkaPizzaSmallToCart(page);

    const cart = getCart(page);
    await cart.getByLabel(/Table Number/i).fill('77');
    await cart.getByRole('button', { name: /Place Order/i }).click();

    const reviewDialog = page.getByRole('dialog');
    await reviewDialog.getByRole('button', { name: /Confirm & Place Order/i }).click();

    const successDialog = page.getByRole('dialog');
    await expect(successDialog).toContainText(/Order #.* placed/i);
    await successDialog.getByRole('button', { name: /^OK$/i }).click();

    await page.getByRole('button', { name: /Today's Orders/i }).click();
    await expect(page.getByText(/Table 77/i).first()).toBeVisible();
  });

  test('Cancel Order and Undo are NOT visible for the cashier; they ARE visible for admin', async ({
    page,
  }) => {
    // Cashier
    await signIn(page, CASHIER);
    await addTikkaPizzaSmallToCart(page);

    const cart = getCart(page);
    await cart.getByLabel(/Table Number/i).fill('12');
    await cart.getByRole('button', { name: /Place Order/i }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Confirm & Place Order/i }).click();

    const cashierSuccessDialog = page.getByRole('dialog');
    await expect(cashierSuccessDialog).toContainText(/Order #.* placed/i);
    await expect(page.getByRole('button', { name: /Undo/i })).toHaveCount(0);
    await cashierSuccessDialog.getByRole('button', { name: /^OK$/i }).click();

    await page.getByRole('button', { name: /Today's Orders/i }).click();
    await page.getByText(/Table 12/i).first().click();
    const orderDialog = page.getByRole('dialog');
    await expect(orderDialog).toBeVisible();
    await expect(orderDialog.getByRole('button', { name: /Cancel Order/i })).toHaveCount(0);
    await orderDialog.getByRole('button', { name: /Close order details/i }).click();

    await page.getByRole('button', { name: /Logout/i }).click();

    // Admin
    await signIn(page, ADMIN);
    await expect(page).toHaveURL(/\/admin$/);
    await page.goto('/pos');

    await addTikkaPizzaSmallToCart(page);
    await getCart(page).getByLabel(/Table Number/i).fill('14');
    await getCart(page).getByRole('button', { name: /Place Order/i }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Confirm & Place Order/i }).click();

    await expect(page.getByRole('button', { name: /Undo/i })).toBeVisible();
    const adminSuccessDialog = page.getByRole('dialog');
    await expect(adminSuccessDialog).toContainText(/Order #.* placed/i);
    await adminSuccessDialog.getByRole('button', { name: /^OK$/i }).click();

    await page.getByRole('button', { name: /Today's Orders/i }).click();
    await page.getByText(/Table 14/i).first().click();
    const adminOrderDialog = page.getByRole('dialog');
    await expect(adminOrderDialog).toBeVisible();
    await expect(adminOrderDialog.getByRole('button', { name: /Cancel Order/i })).toBeVisible();
  });

  test('the change-password (key) button opens the change-password modal', async ({ page }) => {
    await signIn(page, CASHIER);
    await expect(page).toHaveURL(/\/pos$/);

    await page.getByRole('button', { name: 'Change my password' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Change My Password' })).toBeVisible();
    await expect(dialog.getByLabel(/Current Password/i)).toBeVisible();
  });

  test('there is no discount input and no admin PIN modal anywhere in the cashier screen', async ({
    page,
  }) => {
    await signIn(page, CASHIER);
    await expect(page).toHaveURL(/\/pos$/);

    await expect(page.locator('#pos-discount')).toHaveCount(0);
    await expect(page.getByLabel(/Discount/i)).toHaveCount(0);
    await expect(page.getByText(/Admin PIN/i)).toHaveCount(0);
  });

  test('Admin panel button is visible only for admin and navigates to /admin without reload', async ({
    page,
  }) => {
    await signIn(page, CASHIER);
    await expect(page).toHaveURL(/\/pos$/);
    await expect(page.getByRole('link', { name: 'Admin panel' })).toHaveCount(0);

    await page.getByRole('button', { name: /Logout/i }).click();
    await signIn(page, ADMIN);
    await expect(page).toHaveURL(/\/admin$/);

    await page.getByRole('link', { name: /Cashier POS/i }).click();
    await expect(page).toHaveURL(/\/pos$/);

    await page.evaluate(() => {
      window.__spaMarker = true;
    });
    const adminLink = page.getByRole('link', { name: 'Admin panel' });
    await expect(adminLink).toBeVisible();
    await adminLink.click();
    await expect(page).toHaveURL(/\/admin$/);
    expect(await page.evaluate(() => window.__spaMarker)).toBe(true);
  });

  test('online payment option hides Amount Received and places an online order cleanly', async ({
    page,
  }) => {
    await signIn(page, CASHIER);
    await expect(page).toHaveURL(/\/pos$/);

    await addTikkaPizzaSmallToCart(page);
    const cart = getCart(page);
    await cart.getByLabel(/Table Number/i).fill('21');

    // Amount Received shows for Cash and hides for Online
    await expect(cart.getByLabel(/Amount Received/i)).toBeVisible();
    await cart.getByRole('button', { name: 'Online' }).click();
    await expect(cart.getByLabel(/Amount Received/i)).toHaveCount(0);

    await cart.getByRole('button', { name: /Place Order/i }).click();
    const reviewDialog = page.getByRole('dialog');
    await expect(reviewDialog).toContainText(/online/i);
    await expect(reviewDialog).not.toContainText(/Cash Received:/i);
    await reviewDialog.getByRole('button', { name: /Confirm & Place Order/i }).click();

    const successDialog = page.getByRole('dialog');
    await expect(successDialog).toContainText(/Order #.* placed/i);
    await successDialog.getByRole('button', { name: /^OK$/i }).click();

    await page.getByRole('button', { name: /Today's Orders/i }).click();
    const row = page.locator('[role="button"]').filter({ hasText: 'Table 21' }).first();
    await expect(row).toContainText(/online · Paid/i);
    await row.click();

    const detailDialog = page.getByRole('dialog');
    await expect(detailDialog).toContainText('Paid (ONLINE)');
    await expect(detailDialog.getByRole('button', { name: 'Online' })).toHaveCount(0);
  });

  test('selecting Delivery defaults payment to Online, and choosing Cash afterwards sticks', async ({
    page,
  }) => {
    await signIn(page, CASHIER);
    await expect(page).toHaveURL(/\/pos$/);

    await addTikkaPizzaSmallToCart(page);
    const cart = getCart(page);

    await expect(cart.getByRole('button', { name: 'Cash' })).toHaveClass(/text-\[#EA580C\]/);
    await expect(cart.getByLabel(/Amount Received/i)).toBeVisible();
    await cart.getByRole('button', { name: 'Delivery' }).click();
    await expect(cart.getByRole('button', { name: 'Online' })).toHaveClass(/text-\[#EA580C\]/);
    await expect(cart.getByLabel(/Amount Received/i)).toHaveCount(0);

    await cart.getByRole('button', { name: 'Cash' }).click();
    await expect(cart.getByRole('button', { name: 'Cash' })).toHaveClass(/text-\[#EA580C\]/);
    await expect(cart.getByLabel(/Amount Received/i)).toBeVisible();

    await cart.getByRole('button', { name: 'Dine-in' }).click();
    await expect(cart.getByRole('button', { name: 'Cash' })).toHaveClass(/text-\[#EA580C\]/);

    await cart.getByRole('button', { name: 'Delivery' }).click();
    await expect(cart.getByRole('button', { name: 'Online' })).toHaveClass(/text-\[#EA580C\]/);
    await cart.getByLabel(/Customer Phone/i).fill('03009998877');
    await cart.getByLabel(/Delivery Address/i).fill('Street 4, Model Town');

    await cart.getByRole('button', { name: /Place Order/i }).click();
    const reviewDialog = page.getByRole('dialog');
    await expect(reviewDialog).toContainText(/online/i);
    await reviewDialog.getByRole('button', { name: /Confirm & Place Order/i }).click();

    const successDialog = page.getByRole('dialog');
    await expect(successDialog).toContainText(/Order #.* placed/i);
    await successDialog.getByRole('button', { name: /^OK$/i }).click();
  });

  test('POS header and payment buttons fit cleanly at 1280px and 375px', async ({ page }) => {
    await signIn(page, ADMIN);
    await page.goto('/pos');

    for (const width of [1280, 375]) {
      await page.setViewportSize({ width, height: 800 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(overflow, `Horizontal overflow at ${width}px`).toBe(false);
    }

    // Check payment buttons fit inside mobile cart sheet at 375px
    await addTikkaPizzaSmallToCart(page);
    await page.getByRole('button', { name: /View Cart/i }).click();
    const onlineBtn = page.getByRole('button', { name: 'Online' }).last();
    await expect(onlineBtn).toBeVisible();
    const box = await onlineBtn.boundingBox();
    expect(box.x + box.width).toBeLessThanOrEqual(375);
  });
});

test.describe('Admin flow (mock mode)', () => {
  test('Users page loads and lists users; creating a user with a password shorter than 8 characters is rejected', async ({
    page,
  }) => {
    await signIn(page, ADMIN);
    await expect(page).toHaveURL(/\/admin$/);

    await page.getByRole('link', { name: 'Users' }).first().click();
    await expect(page).toHaveURL(/\/admin\/users$/);
    await expect(page.getByText(CASHIER.username).first()).toBeVisible();

    await page.getByRole('button', { name: /Add User/i }).click();
    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible();

    await modal.getByLabel(/Full Name/i).fill('Test Short Pass');
    await modal.getByLabel(/Username/i).fill('shortpassuser');
    await modal.getByLabel(/Password \(min 8 characters\)/i).fill('abc123');
    await modal.getByRole('button', { name: /Create User/i }).click();

    await expect(modal).toContainText(/at least 8 characters/i);
  });

  test('Reports / dashboard pages open without console errors', async ({ page }) => {
    await signIn(page, ADMIN);
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole('heading', { name: /Dashboard/i })).toBeVisible();

    await page.getByRole('link', { name: 'Sales History' }).first().click();
    await expect(page).toHaveURL(/\/admin\/sales$/);
    await expect(page.getByRole('heading', { name: /Sales History/i })).toBeVisible();

    await page.getByRole('link', { name: 'Monthly Report' }).first().click();
    await expect(page).toHaveURL(/\/admin\/reports$/);
    await expect(page.getByRole('heading', { name: /Monthly Report/i })).toBeVisible();
  });

  test('Z-report displays cash refunds and card refunds in POS Close Shift and Admin Sales History', async ({
    page,
  }) => {
    await signIn(page, ADMIN);
    await page.getByRole('link', { name: 'Sales History' }).first().click();
    await expect(page).toHaveURL(/\/admin\/sales$/);

    const salesZCard = page.getByTestId('zreport-card').first();
    await expect(salesZCard).toBeVisible();
    await expect(salesZCard.getByTestId('zreport-cash-sales-gross')).toBeVisible();
    await expect(salesZCard.getByTestId('zreport-cash-refunds')).toBeVisible();
    await expect(salesZCard.getByTestId('zreport-card-refunds')).toBeVisible();
    await expect(salesZCard.getByTestId('zreport-expected-cash')).toBeVisible();

    await page.goto('/pos');
    await page.getByRole('button', { name: 'Close Shift' }).click();
    const posZCard = page.getByTestId('zreport-card').first();
    await expect(posZCard).toBeVisible();
    await expect(posZCard.getByTestId('zreport-cash-refunds')).toBeVisible();
    await expect(posZCard.getByTestId('zreport-card-refunds')).toBeVisible();
  });
});
