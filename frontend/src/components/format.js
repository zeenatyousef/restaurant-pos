const UNPRINTABLE_SCRIPT_RE =
  /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

export function containsUnprintableScript(text) {
  if (text === null || text === undefined) return false;
  return UNPRINTABLE_SCRIPT_RE.test(String(text));
}

export function formatRs(amount) {
  const num = Number(amount || 0);
  const abs = Math.abs(num);
  const formatted = abs.toLocaleString('en-PK');
  return num < 0 ? `-Rs ${formatted}` : `Rs ${formatted}`;
}

export function formatMonthLabel(monthStr) {
  if (!monthStr) return '';
  const ym = String(monthStr).slice(0, 7);
  const [year, month] = ym.split('-').map(Number);
  if (!year || !month) return monthStr;
  const date = new Date(year, month - 1, 1);
  return date.toLocaleDateString('en-PK', { month: 'short', year: 'numeric' });
}

export function formatOrderType(type) {
  if (type === 'dine_in') return 'Dine-in';
  if (type === 'takeaway') return 'Takeaway';
  if (type === 'delivery') return 'Delivery';
  return type || '-';
}

export function formatPaymentMethod(method) {
  const m = String(method || '').trim().toLowerCase();
  if (m === 'cash') return 'Cash';
  if (m === 'card') return 'Card';
  if (m === 'online') return 'Online';
  if (m === 'credit') return 'Udhar';
  return method || '-';
}

export function downloadCsv(filename, headers, rows, { preambleRows = [] } = {}) {
  const escapeCell = (val) => {
    const str = val === null || val === undefined ? '' : String(val);
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvLines = [
    ...preambleRows.map((row) => row.map(escapeCell).join(',')),
    headers.map(escapeCell).join(','),
    ...rows.map((row) => row.map(escapeCell).join(',')),
  ];
  const blob = new Blob(['\uFEFF' + csvLines.join('\r\n') + '\r\n'], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
