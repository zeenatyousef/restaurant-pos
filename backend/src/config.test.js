import { describe, expect, spyOn, test } from 'bun:test';
import { buildConfig } from './config.js';

describe('buildConfig printing options', () => {
  test('uses safe defaults when printing env vars are unset', () => {
    const warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const cfg = buildConfig({});
      expect(cfg.kitchenPrinter).toBe('');
      expect(cfg.openDrawer).toBe(false);
      expect(cfg.drawerPin).toBe(0);
      expect(cfg.drawerPulseOn).toBe(25);
      expect(cfg.drawerPulseOff).toBe(250);
      expect(cfg.cutMode).toBe('partial');
      expect(cfg.cutFeedLines).toBe(0);
      expect(cfg.printWidthDots).toBe(null);
      expect(cfg.printerStatusCheck).toBe(false);
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('parses valid printing env vars', () => {
    const warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const cfg = buildConfig({
        KITCHEN_PRINTER: '  BIXOLON Kitchen  ',
        OPEN_DRAWER: 'true',
        DRAWER_PIN: '1',
        DRAWER_PULSE_ON: '50',
        DRAWER_PULSE_OFF: '200',
        CUT_MODE: 'FULL',
        CUT_FEED_LINES: '2',
        PRINT_WIDTH_DOTS: '576',
        PRINTER_STATUS_CHECK: 'true',
      });
      expect(cfg.kitchenPrinter).toBe('BIXOLON Kitchen');
      expect(cfg.openDrawer).toBe(true);
      expect(cfg.drawerPin).toBe(1);
      expect(cfg.drawerPulseOn).toBe(50);
      expect(cfg.drawerPulseOff).toBe(200);
      expect(cfg.cutMode).toBe('full');
      expect(cfg.cutFeedLines).toBe(2);
      expect(cfg.printWidthDots).toBe(576);
      expect(cfg.printerStatusCheck).toBe(true);
      expect(warnSpy).not.toHaveBeenCalled();

      const noneCfg = buildConfig({ CUT_MODE: ' none ' });
      expect(noneCfg.cutMode).toBe('none');
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('logs warnings and falls back to defaults on invalid drawer/cut values', () => {
    const warnings = [];
    const warnSpy = spyOn(console, 'warn').mockImplementation((msg) => warnings.push(msg));
    try {
      const cfg = buildConfig({
        DRAWER_PIN: '5',
        DRAWER_PULSE_ON: 'abc',
        DRAWER_PULSE_OFF: '300',
        CUT_MODE: 'diagonal',
      });
      expect(cfg.drawerPin).toBe(0);
      expect(cfg.drawerPulseOn).toBe(25);
      expect(cfg.drawerPulseOff).toBe(250);
      expect(cfg.cutMode).toBe('partial');
      expect(warnings.length).toBe(4);
      expect(warnings.some((w) => w.includes('DRAWER_PIN'))).toBe(true);
      expect(warnings.some((w) => w.includes('DRAWER_PULSE_ON'))).toBe(true);
      expect(warnings.some((w) => w.includes('DRAWER_PULSE_OFF'))).toBe(true);
      expect(warnings.some((w) => w.includes('CUT_MODE'))).toBe(true);
    } finally {
      warnSpy.mockRestore();
    }
  });
});
