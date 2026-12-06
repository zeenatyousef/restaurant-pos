import { describe, it, expect } from 'vitest';
import { BRAND_NAME, FOOTER_FULL, FOOTER_COMPACT } from '../pages/pos/branding.js';

describe('POS branding footer constants', () => {
  it('uses the current year dynamically for full and compact footers', () => {
    const year = new Date().getFullYear();
    expect(BRAND_NAME).toBe('Gen-Z Tech');
    expect(FOOTER_FULL).toBe(
      `© ${year} Gen-Z Tech. All rights reserved. · Powered by Gen-Z Tech`
    );
    expect(FOOTER_COMPACT).toBe(`© ${year} · Powered by Gen-Z Tech`);
  });
});
