function roundCurrency(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

function daysInMonth(year, monthIndexZeroBased) {
  return new Date(Date.UTC(year, monthIndexZeroBased + 1, 0)).getUTCDate();
}

function formatDateUTC(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseDateUTC(dateStr) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr).trim());
  if (!match) {
    throw new Error(`Invalid date format (expected YYYY-MM-DD): ${dateStr}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month || dt.getUTCDate() !== day) {
    throw new Error(`Invalid calendar date: ${dateStr}`);
  }
  return dt;
}

function getTodayDateString() {
  return formatDateUTC(new Date());
}

/**
 * Generates an array of monthly installment objects.
 * Each installment uses monthlyDueDay clamped to the last valid day of that month
 * (e.g., day 31 in Feb becomes Feb 28 or Feb 29).
 *
 * If start_date is after monthlyDueDay in the start month? Wait: installment 1
 * starts on the start_date's month (clamped to monthlyDueDay), OR if the clamped
 * date in start month is strictly before start_date, it shifts to the next month
 * so the first installment is never due before the loan even started.
 */
function generateInstallmentSchedule({
  startDate,
  durationMonths,
  monthlyDueDay,
  monthlyEmiAmount,
  financedAmount,
}) {
  const start = parseDateUTC(startDate);
  const count = Number(durationMonths);
  const dueDay = Number(monthlyDueDay);
  const emiAmount = roundCurrency(monthlyEmiAmount);
  const financed = roundCurrency(financedAmount);

  if (!Number.isInteger(count) || count < 1 || count > 120) {
    throw new Error('durationMonths must be an integer between 1 and 120');
  }
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
    throw new Error('monthlyDueDay must be an integer between 1 and 31');
  }
  if (emiAmount <= 0) {
    throw new Error('monthlyEmiAmount must be greater than zero');
  }

  let baseYear = start.getUTCFullYear();
  let baseMonth = start.getUTCMonth();

  const firstMonthClampedDay = Math.min(dueDay, daysInMonth(baseYear, baseMonth));
  const candidateFirst = new Date(Date.UTC(baseYear, baseMonth, firstMonthClampedDay));
  if (candidateFirst < start) {
    baseMonth += 1;
    if (baseMonth > 11) {
      baseMonth = 0;
      baseYear += 1;
    }
  }

  // Only adjust the final installment for rounding cents when monthly EMI matches principal/months closely
  const totalAtFixedEmi = roundCurrency(emiAmount * count);
  const adjustRoundingOnLast =
    financed > 0 && Math.abs(totalAtFixedEmi - financed) > 0 && Math.abs(totalAtFixedEmi - financed) <= 1;

  const installments = [];
  for (let i = 0; i < count; i += 1) {
    const totalMonths = baseYear * 12 + baseMonth + i;
    const y = Math.floor(totalMonths / 12);
    const m = totalMonths % 12;
    const d = Math.min(dueDay, daysInMonth(y, m));
    const dueDate = formatDateUTC(new Date(Date.UTC(y, m, d)));

    let amount = emiAmount;
    if (adjustRoundingOnLast && i === count - 1) {
      amount = roundCurrency(financed - emiAmount * (count - 1));
    }

    installments.push({
      installmentNumber: i + 1,
      dueDate,
      emiAmount: roundCurrency(amount),
    });
  }

  const totalEmiPayable = roundCurrency(
    installments.reduce((sum, item) => sum + item.emiAmount, 0)
  );

  return { installments, totalEmiPayable };
}

/**
 * Computes installment status cleanly from amounts and due date.
 */
function computeInstallmentStatus(emiAmount, paidAmount, dueDate, todayStr = getTodayDateString()) {
  const emi = roundCurrency(emiAmount);
  const paid = roundCurrency(paidAmount);
  if (paid + 0.009 >= emi) {
    return 'Paid';
  }
  if (dueDate < todayStr) {
    return 'Overdue';
  }
  if (paid > 0) {
    return 'Partial';
  }
  return 'Pending';
}

/**
 * Computes bounce outstanding and status cleanly.
 */
function computeBounceTotals({ bounceAmount, penaltyAmount, paidAmount = 0, waivedAmount = 0 }) {
  const bounce = roundCurrency(bounceAmount);
  const penalty = roundCurrency(penaltyAmount);
  const total = roundCurrency(bounce + penalty);
  const paid = roundCurrency(paidAmount);
  const waived = roundCurrency(waivedAmount);
  const outstanding = Math.max(0, roundCurrency(total - paid - waived));

  let status = 'Pending';
  if (outstanding <= 0.009) {
    status = waived > 0 && paid <= 0.009 ? 'Waived' : waived >= total - 0.009 ? 'Waived' : 'Paid';
  }
  return { totalBounceAmount: total, outstandingAmount: outstanding, status };
}

function buildWhatsAppUrl({ phone, message, defaultCountryCode = '91' }) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return null;
  const fullNumber = digits.length === 10 ? `${defaultCountryCode}${digits}` : digits;
  return `https://wa.me/${fullNumber}?text=${encodeURIComponent(message)}`;
}

function addDaysUTC(dateStr, days) {
  const dt = parseDateUTC(dateStr);
  dt.setUTCDate(dt.getUTCDate() + Number(days));
  return formatDateUTC(dt);
}

function calculateOverdueDays(dueDateStr, todayStr = getTodayDateString()) {
  const due = parseDateUTC(dueDateStr);
  const today = parseDateUTC(todayStr);
  const diff = Math.floor((today - due) / (24 * 60 * 60 * 1000));
  return Math.max(0, diff);
}

/**
 * Computes incremental charge & cumulative carried-forward total for one bounce period.
 * Example (initial=100, additional=100, max=null):
 *   period 1 (day 15): prev=0   -> new=100, total=100
 *   period 2 (day 30): prev=100 -> new=100, total=200
 *   period 3 (day 45): prev=200 -> new=100, total=300
 */
function computeBounceChargeForPeriod({
  period,
  initialBounceAmount,
  additionalBounceAmount,
  previousCumulative = 0,
  maximumBounceAmount = null,
  emiAmount = 0,
  paidAmount = 0,
  partialPaymentPolicy = 'CHARGE_IF_UNPAID',
}) {
  const prev = roundCurrency(previousCumulative);
  const emi = roundCurrency(emiAmount);
  const paid = roundCurrency(paidAmount);
  const remaining = Math.max(0, roundCurrency(emi - paid));

  if (emi > 0 && remaining <= 0.009) {
    return { newCharge: 0, totalBounce: prev, skippedReason: 'PAID' };
  }

  let rawCharge = roundCurrency(period === 1 ? initialBounceAmount : additionalBounceAmount);
  if (rawCharge <= 0) {
    return { newCharge: 0, totalBounce: prev, skippedReason: 'ZERO_CONFIG' };
  }

  if (paid > 0.009 && remaining > 0.009) {
    if (partialPaymentPolicy === 'SKIP_IF_PARTIAL') {
      return { newCharge: 0, totalBounce: prev, skippedReason: 'PARTIAL_SKIPPED' };
    }
    if (partialPaymentPolicy === 'PROPORTIONAL' && emi > 0) {
      rawCharge = roundCurrency(rawCharge * (remaining / emi));
    }
  }

  let actualCharge = rawCharge;
  if (maximumBounceAmount !== null && maximumBounceAmount !== undefined) {
    const cap = roundCurrency(maximumBounceAmount);
    const remainingCap = Math.max(0, roundCurrency(cap - prev));
    actualCharge = Math.min(actualCharge, remainingCap);
  }

  actualCharge = roundCurrency(actualCharge);
  if (actualCharge <= 0.009) {
    return { newCharge: 0, totalBounce: prev, skippedReason: 'CAP_REACHED' };
  }

  return {
    newCharge: actualCharge,
    totalBounce: roundCurrency(prev + actualCharge),
    skippedReason: null,
  };
}

function generateBouncePreviewSchedule({
  dueDate,
  initialBounceAmount = 100,
  additionalBounceAmount = 100,
  intervalDays = 15,
  maximumBounceAmount = null,
  periods = 4,
}) {
  const schedule = [];
  let running = 0;

  if (dueDate) {
    schedule.push({
      period: 0,
      chargeDate: dueDate,
      overdueDays: 0,
      previousAmount: 0,
      newCharge: 0,
      totalBounce: 0,
    });
  }

  for (let p = 1; p <= periods; p += 1) {
    const res = computeBounceChargeForPeriod({
      period: p,
      initialBounceAmount,
      additionalBounceAmount,
      previousCumulative: running,
      maximumBounceAmount,
    });
    const overdueDays = p * Number(intervalDays);
    schedule.push({
      period: p,
      chargeDate: dueDate ? addDaysUTC(dueDate, overdueDays) : null,
      overdueDays,
      previousAmount: running,
      newCharge: res.newCharge,
      totalBounce: res.totalBounce,
      capped: res.skippedReason === 'CAP_REACHED' || (maximumBounceAmount !== null && maximumBounceAmount !== undefined && res.totalBounce >= Number(maximumBounceAmount)),
    });
    running = res.totalBounce;
  }

  return schedule;
}

module.exports = {
  roundCurrency,
  daysInMonth,
  formatDateUTC,
  parseDateUTC,
  getTodayDateString,
  generateInstallmentSchedule,
  computeInstallmentStatus,
  computeBounceTotals,
  buildWhatsAppUrl,
  addDaysUTC,
  calculateOverdueDays,
  computeBounceChargeForPeriod,
  generateBouncePreviewSchedule,
};
