const ESC = 0x1b;
const GS = 0x1d;

const CMD_INIT = Buffer.from([ESC, 0x40]); // ESC @
const CMD_FONT_A = Buffer.from([ESC, 0x4d, 0x00]); // ESC M 0 (normal Font A)
const CMD_FONT_B = Buffer.from([ESC, 0x4d, 0x01]); // ESC M 1 (smaller Font B)
const CMD_BOLD_ON = Buffer.from([ESC, 0x45, 0x01]); // ESC E 1 (bold on)
const CMD_BOLD_OFF = Buffer.from([ESC, 0x45, 0x00]); // ESC E 0 (bold off)
const CMD_ALIGN_LEFT = Buffer.from([ESC, 0x61, 0x00]); // ESC a 0 (left align)
const CMD_ALIGN_CENTER = Buffer.from([ESC, 0x61, 0x01]); // ESC a 1 (center align)
const CMD_DOUBLE_HEIGHT_ON = Buffer.from([GS, 0x21, 0x01]); // GS ! 0x01 (1x width, 2x height)
const CMD_DOUBLE_ON = Buffer.from([GS, 0x21, 0x11]); // GS ! 0x11 (2x width & height)
const CMD_DOUBLE_OFF = Buffer.from([GS, 0x21, 0x00]); // GS ! 0x00 (normal size)
const CMD_LEFT_MARGIN_ZERO = Buffer.from([GS, 0x4c, 0x00, 0x00]); // GS L 0 0
const CMD_PARTIAL_CUT = Buffer.from([GS, 0x56, 66, 0]); // GS V 66 0
const CMD_FULL_CUT = Buffer.from([GS, 0x56, 65, 0]); // GS V 65 0

const DEFAULT_DRAWER_PIN = 0;
const DEFAULT_DRAWER_PULSE_ON = 25;
const DEFAULT_DRAWER_PULSE_OFF = 250;
const DEFAULT_CUT_MODE = 'partial';
const DEFAULT_CUT_FEED_LINES = 0;
const NONE_CUT_MIN_FEED_LINES = 3;

function resolveEscPosOptions({
  openDrawer = false,
  drawerPin,
  drawerPulseOn,
  drawerPulseOff,
  cutMode,
  cutFeedLines,
  printWidthDots,
} = {}) {
  const warnings = [];

  let pin = DEFAULT_DRAWER_PIN;
  if (drawerPin !== undefined && drawerPin !== '') {
    const n = typeof drawerPin === 'boolean' ? NaN : Number(drawerPin);
    if (Number.isInteger(n) && (n === 0 || n === 1)) {
      pin = n;
    } else {
      warnings.push(`drawerPin=${drawerPin}->${DEFAULT_DRAWER_PIN}`);
    }
  }

  let pulseOn = DEFAULT_DRAWER_PULSE_ON;
  if (drawerPulseOn !== undefined && drawerPulseOn !== '') {
    const n = typeof drawerPulseOn === 'boolean' ? NaN : Number(drawerPulseOn);
    if (Number.isInteger(n) && n >= 0 && n <= 255) {
      pulseOn = n;
    } else {
      warnings.push(`drawerPulseOn=${drawerPulseOn}->${DEFAULT_DRAWER_PULSE_ON}`);
    }
  }

  let pulseOff = DEFAULT_DRAWER_PULSE_OFF;
  if (drawerPulseOff !== undefined && drawerPulseOff !== '') {
    const n = typeof drawerPulseOff === 'boolean' ? NaN : Number(drawerPulseOff);
    if (Number.isInteger(n) && n >= 0 && n <= 255) {
      pulseOff = n;
    } else {
      warnings.push(`drawerPulseOff=${drawerPulseOff}->${DEFAULT_DRAWER_PULSE_OFF}`);
    }
  }

  let resolvedCut = DEFAULT_CUT_MODE;
  if (cutMode !== undefined && cutMode !== '') {
    const normalized = String(cutMode).trim().toLowerCase();
    if (normalized === 'partial' || normalized === 'full' || normalized === 'none') {
      resolvedCut = normalized;
    } else {
      warnings.push(`cutMode=${cutMode}->${DEFAULT_CUT_MODE}`);
    }
  }

  let resolvedCutFeedLines = DEFAULT_CUT_FEED_LINES;
  if (cutFeedLines !== undefined && cutFeedLines !== null && cutFeedLines !== '') {
    const n = typeof cutFeedLines === 'boolean' ? NaN : Number(cutFeedLines);
    if (Number.isInteger(n) && n >= 0 && n <= 10) {
      resolvedCutFeedLines = n;
    } else {
      warnings.push(`cutFeedLines=${cutFeedLines}->${DEFAULT_CUT_FEED_LINES}`);
    }
  }

  let resolvedPrintWidthDots = null;
  if (printWidthDots !== undefined && printWidthDots !== null && printWidthDots !== '') {
    const n = typeof printWidthDots === 'boolean' ? NaN : Number(printWidthDots);
    if (Number.isInteger(n) && n >= 200 && n <= 832) {
      resolvedPrintWidthDots = n;
    } else {
      warnings.push(`printWidthDots=${printWidthDots}->unset`);
    }
  }

  if (warnings.length > 0) {
    console.warn(`[escpos] Invalid printer options (${warnings.join(', ')}); using defaults`);
  }

  return {
    openDrawer: Boolean(openDrawer),
    drawerPin: pin,
    drawerPulseOn: pulseOn,
    drawerPulseOff: pulseOff,
    cutMode: resolvedCut,
    cutFeedLines: resolvedCutFeedLines,
    printWidthDots: resolvedPrintWidthDots,
  };
}

function toAsciiBytes(text) {
  const clean = String(text ?? '').replace(/\r/g, '');
  const out = Buffer.alloc(clean.length);
  for (let i = 0; i < clean.length; i += 1) {
    const code = clean.charCodeAt(i);
    // Keep printable ASCII + tab; replace non-ASCII/control chars with '?'
    out[i] = (code >= 0x20 && code <= 0x7e) || code === 0x09 ? code : 0x3f;
  }
  return out;
}

/**
 * Converts slip text lines into a raw ESC/POS buffer.
 * Lines starting with "##" print in double width/height.
 * Optional options.lineStyles[i] applies { bold, size: 'normal'|'double'|'double-height', align: 'left'|'center', font: 'A'|'B' }.
 */
export function buildEscPosBuffer(lines, options = {}) {
  const opts = resolveEscPosOptions(options);
  const lineStyles = Array.isArray(options.lineStyles) ? options.lineStyles : null;
  const chunks = [CMD_INIT];
  if (opts.printWidthDots !== null) {
    const nL = opts.printWidthDots & 0xff;
    const nH = (opts.printWidthDots >> 8) & 0xff;
    chunks.push(CMD_LEFT_MARGIN_ZERO, Buffer.from([GS, 0x57, nL, nH]));
  }
  const nl = Buffer.from([0x0a]);

  for (let i = 0; i < lines.length; i += 1) {
    const line = String(lines[i] ?? '');
    const style = lineStyles?.[i] || null;

    if (style) {
      const size = style.size || 'normal';
      const bold = Boolean(style.bold);
      const center = style.align === 'center';
      const fontB = style.font === 'B';
      const text = center ? line.trim() : line;

      if (size === 'double') chunks.push(CMD_DOUBLE_ON);
      else if (size === 'double-height') chunks.push(CMD_DOUBLE_HEIGHT_ON);
      if (bold) chunks.push(CMD_BOLD_ON);
      if (center) chunks.push(CMD_ALIGN_CENTER);
      if (fontB) chunks.push(CMD_FONT_B);

      chunks.push(toAsciiBytes(text), nl);

      if (fontB) chunks.push(CMD_FONT_A);
      if (center) chunks.push(CMD_ALIGN_LEFT);
      if (bold) chunks.push(CMD_BOLD_OFF);
      if (size === 'double' || size === 'double-height') chunks.push(CMD_DOUBLE_OFF);
    } else if (line.startsWith('##')) {
      chunks.push(CMD_DOUBLE_ON, toAsciiBytes(line.slice(2).trimStart()), nl, CMD_DOUBLE_OFF);
    } else {
      chunks.push(toAsciiBytes(line), nl);
    }
  }

  const feedLines = opts.cutMode === 'none'
    ? Math.max(NONE_CUT_MIN_FEED_LINES, opts.cutFeedLines)
    : opts.cutFeedLines;
  if (feedLines > 0) {
    chunks.push(Buffer.from('\n'.repeat(feedLines), 'ascii'));
  }
  if (opts.cutMode === 'partial') {
    chunks.push(CMD_PARTIAL_CUT);
  } else if (opts.cutMode === 'full') {
    chunks.push(CMD_FULL_CUT);
  }

  if (opts.openDrawer) {
    chunks.push(Buffer.from([ESC, 0x70, opts.drawerPin, opts.drawerPulseOn, opts.drawerPulseOff]));
  }

  return Buffer.concat(chunks);
}
