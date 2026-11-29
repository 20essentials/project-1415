import { describe, expect, it } from 'vitest';
import { createSiteCopyTranslatorFrom, type SiteCopySnapshot } from '@/shared/site-copy';

const primary: SiteCopySnapshot = {
  about: { growValue1Title: 'Hand-pollinated' },
  account: { welcome: 'Welcome back, {{name}}.' },
  cart: {
    coupon: JSON.stringify({ 'gift-card': 'Gift cards are excluded', label: 'Coupon code' }),
    metaTitle: 'Cart — {count} items',
  },
};

const spanish: SiteCopySnapshot = {
  about: { growValue1Title: 'Polinizado a mano' },
  cart: { coupon: JSON.stringify({ label: 'Código de cupón' }) },
};

describe('createSiteCopyTranslatorFrom', () => {
  it('maps dotted translation keys to CMS field keys', () => {
    const t = createSiteCopyTranslatorFrom(spanish, primary);
    expect(t('about.grow.value-1.title')).toBe('Polinizado a mano');
  });

  it('falls back to the primary snapshot for missing translations', () => {
    const t = createSiteCopyTranslatorFrom(spanish, primary);
    expect(t('account.welcome', { name: 'Ana' })).toBe('Welcome back, Ana.');
  });

  it('interpolates both {{name}} and {name} placeholders', () => {
    const t = createSiteCopyTranslatorFrom(primary, primary);
    expect(t('account.welcome', { name: 'Ana' })).toBe('Welcome back, Ana.');
    expect(t('cart.meta-title', { count: 3 })).toBe('Cart — 3 items');
  });

  it('reads nested keys out of JSON fields', () => {
    const t = createSiteCopyTranslatorFrom(spanish, primary);
    expect(t('cart.coupon.label')).toBe('Código de cupón');
    expect(t('cart.coupon.gift-card')).toBe('Gift cards are excluded');
  });

  it('returns the key when no snapshot has it', () => {
    const t = createSiteCopyTranslatorFrom(spanish, primary);
    expect(t('missing.copy')).toBe('missing.copy');
  });
});
