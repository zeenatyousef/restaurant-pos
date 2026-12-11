import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEscPosBuffer } from '../src/printing/escpos.js';
import { buildConfig } from '../src/config.js';

test('default buffer ends with newline + GS V 66 0, no 4-newline run, and no GS L / GS W bytes', () => {
  const buf = buildEscPosBuffer(['Order #1']);
  const expected = Buffer.concat([
    Buffer.from([0x1b, 0x40]),
    Buffer.from('Order #1\n', 'ascii'),
    Buffer.from([0x1d, 0x56, 66, 0]),
  ]);
  assert.equal(buf.equals(expected), true);
  assert.equal(buf.includes(Buffer.from('\n\n\n\n', 'ascii')), false);
  assert.equal(buf.includes(Buffer.from([0x1d, 0x4c])), false);
  assert.equal(buf.includes(Buffer.from([0x1d, 0x57])), false);
});

test('cutFeedLines: 2 adds exactly 2 newlines before GS V 66 0', () => {
  const buf = buildEscPosBuffer(['Order #1'], { cutFeedLines: 2 });
  const expected = Buffer.concat([
    Buffer.from([0x1b, 0x40]),
    Buffer.from('Order #1\n', 'ascii'),
    Buffer.from('\n\n', 'ascii'),
    Buffer.from([0x1d, 0x56, 66, 0]),
  ]);
  assert.equal(buf.equals(expected), true);
});

test('cutMode: none feeds at least 3 lines even when cutFeedLines is 0', () => {
  const buf = buildEscPosBuffer(['Order #1'], { cutMode: 'none', cutFeedLines: 0 });
  const expected = Buffer.concat([
    Buffer.from([0x1b, 0x40]),
    Buffer.from('Order #1\n', 'ascii'),
    Buffer.from('\n\n\n', 'ascii'),
  ]);
  assert.equal(buf.equals(expected), true);
});

test('printWidthDots: 576 emits GS L 0 0 then GS W 40 02 right after ESC @', () => {
  const buf = buildEscPosBuffer(['Order #1'], { printWidthDots: 576 });
  assert.equal(
    buf.subarray(0, 10).equals(Buffer.from([
      0x1b, 0x40,
      0x1d, 0x4c, 0x00, 0x00,
      0x1d, 0x57, 0x40, 0x02,
    ])),
    true
  );
});

test('invalid cutFeedLines and printWidthDots fall back to defaults with console.warn', () => {
  const origWarn = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args.join(' '));
  try {
    const buf = buildEscPosBuffer(['Order #1'], {
      cutFeedLines: 99,
      printWidthDots: 100,
    });
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /cutFeedLines/);
    assert.match(warnings[0], /printWidthDots/);
    assert.equal(buf.includes(Buffer.from([0x1d, 0x4c])), false);
    assert.equal(buf.includes(Buffer.from([0x1d, 0x57])), false);
    assert.equal(
      buf.equals(Buffer.concat([
        Buffer.from([0x1b, 0x40]),
        Buffer.from('Order #1\n', 'ascii'),
        Buffer.from([0x1d, 0x56, 66, 0]),
      ])),
      true
    );

    const cfgWarnings = [];
    console.warn = (...args) => cfgWarnings.push(args.join(' '));
    const cfg = buildConfig({ CUT_FEED_LINES: '-1', PRINT_WIDTH_DOTS: '900' });
    assert.equal(cfg.cutFeedLines, 0);
    assert.equal(cfg.printWidthDots, null);
    assert.equal(cfgWarnings.length, 2);
    assert.equal(cfgWarnings.some((w) => w.includes('CUT_FEED_LINES')), true);
    assert.equal(cfgWarnings.some((w) => w.includes('PRINT_WIDTH_DOTS')), true);
  } finally {
    console.warn = origWarn;
  }
});
