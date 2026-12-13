import { config } from '../../config.js';

export const SLIP_WIDTH = config.slipWidth;

/**
 * Strip non-ASCII characters so 80mm thermal printers never print garbled glyphs.
 */
export function toAscii(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function wrapText(text, width = SLIP_WIDTH, indent = '') {
  const clean = toAscii(text);
  if (!clean) return [];
  const maxContent = Math.max(1, width - indent.length);
  const words = clean.split(' ');
  const lines = [];
  let current = '';

  for (const word of words) {
    if (word.length > maxContent) {
      if (current) {
        lines.push(indent + current);
        current = '';
      }
      for (let i = 0; i < word.length; i += maxContent) {
        lines.push(indent + word.slice(i, i + maxContent));
      }
      continue;
    }

    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxContent) {
      current = candidate;
    } else {
      lines.push(indent + current);
      current = word;
    }
  }

  if (current) {
    lines.push(indent + current);
  }
  return lines;
}

export function centerLine(text, width = SLIP_WIDTH) {
  const clean = toAscii(text);
  if (clean.length >= width) return clean.slice(0, width);
  const leftPad = Math.floor((width - clean.length) / 2);
  return ' '.repeat(leftPad) + clean;
}

export function centerWrapped(text, width = SLIP_WIDTH) {
  return wrapText(text, width).map((line) => centerLine(line, width));
}

export function lrLine(left, right, width = SLIP_WIDTH) {
  const l = toAscii(left);
  const r = toAscii(right);
  if (l.length + 1 + r.length <= width) {
    return l + ' '.repeat(width - l.length - r.length) + r;
  }
  const availableLeft = Math.max(1, width - r.length - 1);
  return `${l.slice(0, availableLeft)} ${r}`.slice(0, width);
}

export function formatMoney(amount) {
  const num = Math.round(Number(amount || 0));
  const abs = Math.abs(num).toLocaleString('en-US');
  return num < 0 ? `-Rs ${abs}` : `Rs ${abs}`;
}

export function formatOrderTypeLabel(type) {
  if (type === 'dine_in') return 'DINE-IN';
  if (type === 'takeaway') return 'TAKEAWAY';
  if (type === 'delivery') return 'DELIVERY';
  return toAscii(type).toUpperCase() || 'ORDER';
}

export function formatOrderDateTime(order) {
  if (order.created_at) {
    const d = new Date(order.created_at);
    if (!Number.isNaN(d.getTime())) {
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const hh = String(d.getHours()).padStart(2, '0');
      const min = String(d.getMinutes()).padStart(2, '0');
      return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
    }
  }
  return toAscii(order.order_date || '');
}

export function divider(char = '-', width = SLIP_WIDTH) {
  return char.repeat(width);
}

const HIDDEN_VARIANTS = new Set(['regular', 'deal', 'platter']);

export function formatSlipItemName(item = {}) {
  const rawName = toAscii(item.name_print || item.item_name || 'Item');
  const variant = toAscii(item.variant_name);
  if (!variant || HIDDEN_VARIANTS.has(variant.toLowerCase())) {
    return rawName;
  }
  return `${rawName} (${variant})`;
}
