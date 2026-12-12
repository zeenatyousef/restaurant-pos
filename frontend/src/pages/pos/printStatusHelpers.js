export function getPrintStatusMeta(status) {
  const s = String(status || 'not_printed').toLowerCase();
  if (s === 'printed') {
    return {
      label: 'Printed',
      chipClass:
        'bg-emerald-100 text-[#16A34A] border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    };
  }
  if (s === 'failed') {
    return {
      label: 'Failed',
      chipClass:
        'bg-red-100 text-[#DC2626] border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
    };
  }
  if (s === 'queued' || s === 'pending' || s === 'printing') {
    return {
      label: 'Printing...',
      chipClass:
        'bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
    };
  }
  return {
    label: 'Not printed',
    chipClass:
      'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  };
}

export function getOrderPrintStatus(order) {
  if (order?.print_status && typeof order.print_status === 'object') {
    return {
      receipt: order.print_status.receipt || 'not_printed',
      kitchen: order.print_status.kitchen || 'not_printed',
    };
  }
  const jobs = Array.isArray(order?.print_jobs) ? order.print_jobs : [];
  const mapPrinter = (printer) => {
    const job = jobs.find((j) => j.printer === printer && j.job_type !== 'cancel');
    if (!job) return 'not_printed';
    if (job.status === 'pending') return 'queued';
    if (job.status === 'cancelled') return 'not_printed';
    return job.status || 'not_printed';
  };
  return {
    receipt: mapPrinter('cashier'),
    kitchen: mapPrinter('kitchen'),
  };
}

export function getPrintButtonLabel(target, status, inFlight) {
  const isReceipt = target === 'receipt';
  if (inFlight) {
    return isReceipt ? 'Printing Receipt...' : 'Printing Kitchen...';
  }
  if (status === 'printed') {
    return isReceipt ? 'Reprint Receipt' : 'Reprint Kitchen Ticket';
  }
  return isReceipt ? 'Print Receipt' : 'Print Kitchen Ticket';
}
