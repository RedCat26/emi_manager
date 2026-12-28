const test = require('node:test');
const assert = require('node:assert/strict');
const {
  roundCurrency,
  generateInstallmentSchedule,
  computeInstallmentStatus,
  computeBounceTotals,
  buildWhatsAppUrl,
  calculateOverdueDays,
  computeBounceChargeForPeriod,
  generateBouncePreviewSchedule,
} = require('../src/utils/emiMath');

test('roundCurrency rounds accurately to two decimal places', () => {
  assert.equal(roundCurrency(100.005), 100.01);
  assert.equal(roundCurrency(1234.567), 1234.57);
  assert.equal(roundCurrency('not-a-number'), 0);
});

test('generateInstallmentSchedule generates exact count and clamps month-end due days', () => {
  const { installments, totalEmiPayable } = generateInstallmentSchedule({
    startDate: '2026-01-31',
    durationMonths: 4,
    monthlyDueDay: 31,
    monthlyEmiAmount: 2500,
    financedAmount: 10000,
  });

  assert.equal(installments.length, 4);
  assert.equal(installments[0].dueDate, '2026-01-31');
  assert.equal(installments[1].dueDate, '2026-02-28');
  assert.equal(installments[2].dueDate, '2026-03-31');
  assert.equal(installments[3].dueDate, '2026-04-30');
  assert.equal(totalEmiPayable, 10000);
});

test('generateInstallmentSchedule handles leap year February 29', () => {
  const { installments } = generateInstallmentSchedule({
    startDate: '2024-01-31',
    durationMonths: 2,
    monthlyDueDay: 31,
    monthlyEmiAmount: 5000,
    financedAmount: 10000,
  });
  assert.equal(installments[1].dueDate, '2024-02-29');
});

test('generateInstallmentSchedule adjusts last installment for penny rounding when matching financed amount', () => {
  const { installments, totalEmiPayable } = generateInstallmentSchedule({
    startDate: '2026-01-05',
    durationMonths: 3,
    monthlyDueDay: 5,
    monthlyEmiAmount: 3333.33,
    financedAmount: 10000,
  });
  assert.equal(installments[0].emiAmount, 3333.33);
  assert.equal(installments[1].emiAmount, 3333.33);
  assert.equal(installments[2].emiAmount, 3333.34);
  assert.equal(totalEmiPayable, 10000);
});

test('generateInstallmentSchedule shifts first due date to next month if clamped date precedes start date', () => {
  const { installments } = generateInstallmentSchedule({
    startDate: '2026-03-20',
    durationMonths: 2,
    monthlyDueDay: 5,
    monthlyEmiAmount: 1000,
    financedAmount: 2000,
  });
  assert.equal(installments[0].dueDate, '2026-04-05');
  assert.equal(installments[1].dueDate, '2026-05-05');
});

test('computeInstallmentStatus marks paid, partial, pending, and overdue correctly', () => {
  assert.equal(computeInstallmentStatus(5000, 5000, '2026-01-01', '2026-12-24'), 'Paid');
  assert.equal(computeInstallmentStatus(5000, 2000, '2026-01-01', '2026-12-24'), 'Overdue');
  assert.equal(computeInstallmentStatus(5000, 0, '2026-01-01', '2026-12-24'), 'Overdue');
  assert.equal(computeInstallmentStatus(5000, 2000, '2026-12-30', '2026-12-24'), 'Partial');
  assert.equal(computeInstallmentStatus(5000, 0, '2026-12-30', '2026-12-24'), 'Pending');
});

test('computeBounceTotals calculates total, outstanding, and statuses accurately', () => {
  assert.deepEqual(
    computeBounceTotals({ bounceAmount: 500, penaltyAmount: 250, paidAmount: 0, waivedAmount: 0 }),
    { totalBounceAmount: 750, outstandingAmount: 750, status: 'Pending' }
  );
  assert.deepEqual(
    computeBounceTotals({ bounceAmount: 500, penaltyAmount: 250, paidAmount: 300, waivedAmount: 0 }),
    { totalBounceAmount: 750, outstandingAmount: 450, status: 'Pending' }
  );
  assert.deepEqual(
    computeBounceTotals({ bounceAmount: 500, penaltyAmount: 250, paidAmount: 750, waivedAmount: 0 }),
    { totalBounceAmount: 750, outstandingAmount: 0, status: 'Paid' }
  );
  assert.deepEqual(
    computeBounceTotals({ bounceAmount: 500, penaltyAmount: 250, paidAmount: 0, waivedAmount: 750 }),
    { totalBounceAmount: 750, outstandingAmount: 0, status: 'Waived' }
  );
});

test('buildWhatsAppUrl formats Indian 10-digit phone numbers and encodes text', () => {
  const url = buildWhatsAppUrl({ phone: '98765-43210', message: 'EMI Due INR 5000', defaultCountryCode: '91' });
  assert.equal(url, 'https://wa.me/919876543210?text=EMI%20Due%20INR%205000');
});

test('calculateOverdueDays computes exact non-negative overdue days', () => {
  assert.equal(calculateOverdueDays('2027-01-05', '2027-01-05'), 0);
  assert.equal(calculateOverdueDays('2027-01-05', '2027-01-20'), 15);
  assert.equal(calculateOverdueDays('2027-01-05', '2027-02-04'), 30);
  assert.equal(calculateOverdueDays('2027-01-05', '2027-01-01'), 0);
});

test('generateBouncePreviewSchedule matches exact 5 Jan / 20 Jan / 4 Feb / 19 Feb / 6 Mar example', () => {
  const rows = generateBouncePreviewSchedule({
    dueDate: '2027-01-05',
    initialBounceAmount: 100,
    additionalBounceAmount: 100,
    intervalDays: 15,
    maximumBounceAmount: null,
    periods: 4,
  });

  assert.equal(rows.length, 5);
  assert.deepEqual(
    rows.map((r) => [r.chargeDate, r.overdueDays, r.previousAmount, r.newCharge, r.totalBounce]),
    [
      ['2027-01-05', 0, 0, 0, 0],
      ['2027-01-20', 15, 0, 100, 100],
      ['2027-02-04', 30, 100, 100, 200],
      ['2027-02-19', 45, 200, 100, 300],
      ['2027-03-06', 60, 300, 100, 400],
    ]
  );
});

test('computeBounceChargeForPeriod enforces maximum cap and partial-payment policies', () => {
  const capped = computeBounceChargeForPeriod({
    period: 3,
    initialBounceAmount: 100,
    additionalBounceAmount: 100,
    previousCumulative: 180,
    maximumBounceAmount: 250,
    emiAmount: 3000,
    paidAmount: 0,
  });
  assert.equal(capped.newCharge, 70);
  assert.equal(capped.totalBounce, 250);

  const capDone = computeBounceChargeForPeriod({
    period: 4,
    initialBounceAmount: 100,
    additionalBounceAmount: 100,
    previousCumulative: 250,
    maximumBounceAmount: 250,
    emiAmount: 3000,
    paidAmount: 0,
  });
  assert.equal(capDone.newCharge, 0);
  assert.equal(capDone.skippedReason, 'CAP_REACHED');

  const skipPartial = computeBounceChargeForPeriod({
    period: 1,
    initialBounceAmount: 100,
    additionalBounceAmount: 100,
    previousCumulative: 0,
    emiAmount: 3000,
    paidAmount: 1500,
    partialPaymentPolicy: 'SKIP_IF_PARTIAL',
  });
  assert.equal(skipPartial.newCharge, 0);
  assert.equal(skipPartial.skippedReason, 'PARTIAL_SKIPPED');

  const prop = computeBounceChargeForPeriod({
    period: 1,
    initialBounceAmount: 100,
    additionalBounceAmount: 100,
    previousCumulative: 0,
    emiAmount: 3000,
    paidAmount: 1500,
    partialPaymentPolicy: 'PROPORTIONAL',
  });
  assert.equal(prop.newCharge, 50);
  assert.equal(prop.totalBounce, 50);
});
