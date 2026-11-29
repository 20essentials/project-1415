// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const { cartFetch } = vi.hoisted(() => ({ cartFetch: vi.fn() }));

vi.mock('@wix/ecom', () => ({
  currentCart: {},
  currentCartV2: {},
}));

vi.mock('@wix/redirects', () => ({ redirects: {} }));

vi.mock('@/shared/analytics', () => ({ trackEvent: vi.fn() }));

import { CartView, type CartLabels } from '@/features/cart/cart-view';

const labels: CartLabels = {
  title: 'Cart',
  loading: 'Loading your cart…',
  empty: 'EMPTY_CART',
  continueShopping: 'Continue shopping',
  errorLoad: 'LOAD_ERROR',
  errorUpdate: 'Failed to update cart',
  errorRemove: 'Failed to remove item',
  errorCheckout: 'Failed to start checkout',
  retry: 'RETRY',
  quantityFor: 'Quantity for {{name}}',
  decreaseQty: 'Decrease quantity',
  increaseQty: 'Increase quantity',
  remove: 'Remove',
  summary: 'Order summary',
  subtotal: 'Subtotal',
  discount: 'Discount',
  total: 'Total',
  redirecting: 'Redirecting…',
  checkout: 'Check out securely',
  product: 'Product',
  coupon: {
    label: 'Coupon code',
    placeholder: 'Enter coupon code',
    apply: 'Apply',
    applying: 'Applying…',
    applied: 'Applied coupon',
    remove: 'Remove',
    invalid: 'Invalid coupon code',
    expired: 'Coupon expired or not valid',
    already: 'Coupon already applied',
    giftCard: 'This coupon cannot be applied to gift cards',
    network: 'Network error while applying coupon',
    unknown: 'Failed to apply coupon',
  },
};

function jsonResponse(payload: unknown) {
  return Promise.resolve({ ok: true, json: () => Promise.resolve(payload) });
}

beforeEach(() => {
  vi.stubGlobal('fetch', (...args: unknown[]) => cartFetch(...args));
});

afterEach(() => {
  cartFetch.mockReset();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe('CartView', () => {
  it('shows the empty state when the visitor has no cart', async () => {
    cartFetch.mockResolvedValue(jsonResponse({ cart: null }));
    render(<CartView labels={labels} />);
    expect(await screen.findByText('EMPTY_CART')).toBeInTheDocument();
  });

  it('shows a friendly error with retry instead of the empty state on a real failure', async () => {
    cartFetch.mockResolvedValue(jsonResponse({ cart: null, error: 'FAILED' }));
    render(<CartView labels={labels} />);
    expect(await screen.findByText('LOAD_ERROR')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'RETRY' })).toBeInTheDocument();
    expect(screen.queryByText('EMPTY_CART')).toBeNull();
  });

  it('shows the same friendly error when the request itself fails', async () => {
    cartFetch.mockRejectedValue(new Error('offline'));
    render(<CartView labels={labels} />);
    expect(await screen.findByText('LOAD_ERROR')).toBeInTheDocument();
  });

  it('recovers from the error state when retry succeeds', async () => {
    cartFetch
      .mockResolvedValueOnce(jsonResponse({ cart: null, error: 'FAILED' }))
      .mockResolvedValueOnce(jsonResponse({ cart: null }));
    render(<CartView labels={labels} />);

    fireEvent.click(await screen.findByRole('button', { name: 'RETRY' }));

    await waitFor(() => expect(screen.getByText('EMPTY_CART')).toBeInTheDocument());
    expect(screen.queryByText('LOAD_ERROR')).toBeNull();
    expect(cartFetch).toHaveBeenCalledTimes(2);
  });
});
