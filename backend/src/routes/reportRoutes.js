const express = require('express');
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const { prisma, toNumber, toDateStr } = require('../db/prisma');
const env = require('../config/env');
const { authenticate, requireTenant } = require('../middleware/auth');
const { AppError, asyncHandler } = require('../utils/errors');
const { roundCurrency, getTodayDateString, parseDateUTC } = require('../utils/emiMath');
const { syncOverdueInstallments } = require('../services/emiService');
const { getIncrementalCharge, getRowOutstanding } = require('../services/bounceService');

const router = express.Router();
router.use(authenticate, requireTenant);

function formatMoney(val) {
  return Number(val || 0).toFixed(2);
}

async function fetchReportData(rawType, query, tenantId) {
  await syncOverdueInstallments(prisma, tenantId);
  const reportType = rawType === 'emi' ? 'pending-emi' : rawType;
  const month = String(query.month || '').trim();
  const customerId = query.customerId ? String(query.customerId) : null;

  switch (reportType) {
    case 'customers': {
      const customers = await prisma.customer.findMany({
        where: { tenantId },
        include: {
          devices: { orderBy: { createdAt: 'desc' } },
          emiAccounts: { orderBy: { createdAt: 'desc' } },
        },
        orderBy: { fullName: 'asc' },
      });
      const rows = customers.map((c) => {
        const d = c.devices[0];
        const a = c.emiAccounts[0];
        return {
          loan_id: c.loanId,
          customer_name: c.fullName,
          phone: c.phone,
          device_name: d?.deviceName || '',
          imei: d?.imei || '',
          guarantor_name: c.guarantorName || '',
          guarantor_phone: c.guarantorPhoneNumber || '',
          guarantor_rel: c.guarantorRelationship === 'Other' ? c.guarantorRelationshipOther || 'Other' : c.guarantorRelationship || '',
          monthly_emi: a ? toNumber(a.monthlyEmiAmount) : 0,
          duration_months: a?.durationMonths || 0,
        };
      });
      return {
        title: 'All Customers Report',
        subtitle: `Total customers: ${rows.length}`,
        columns: [
          { key: 'loan_id', label: 'Loan ID', width: 16, pdfWidth: 64 },
          { key: 'customer_name', label: 'Customer', width: 18, pdfWidth: 72 },
          { key: 'phone', label: 'Phone', width: 14, pdfWidth: 56, isText: true },
          { key: 'device_name', label: 'Device', width: 16, pdfWidth: 64 },
          { key: 'imei', label: 'IMEI', width: 19, pdfWidth: 76, isText: true },
          { key: 'guarantor_name', label: 'Guarantor', width: 16, pdfWidth: 62 },
          { key: 'guarantor_phone', label: 'Guar. Phone', width: 14, pdfWidth: 54, isText: true },
          { key: 'guarantor_rel', label: 'Relation', width: 12, pdfWidth: 44 },
          { key: 'monthly_emi', label: 'EMI', width: 11, pdfWidth: 44, isMoney: true },
          { key: 'duration_months', label: 'Months', width: 8, pdfWidth: 32 },
        ],
        rows,
      };
    }

    case 'monthly-collections': {
      const where = { tenantId };
      if (/^\d{4}-\d{2}$/.test(month)) {
        const [y, m] = month.split('-').map(Number);
        where.paymentDate = {
          gte: new Date(Date.UTC(y, m - 1, 1)),
          lte: new Date(Date.UTC(y, m, 0, 23, 59, 59, 999)),
        };
      }
      const payments = await prisma.emiPayment.findMany({
        where,
        include: {
          customer: true,
          installment: true,
          emiAccount: { include: { device: true } },
          paymentMethod: true,
        },
        orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
      });
      const rows = payments.map((p) => ({
        payment_date: p.paymentDate.toISOString().slice(0, 10),
        customer_code: p.customer.customerCode,
        customer_name: p.customer.fullName,
        device_name: p.emiAccount.device.deviceName,
        imei: p.emiAccount.device.imei,
        installment_number: p.installment.installmentNumber,
        amount: toNumber(p.amount),
        payment_method: p.paymentMethod?.name || 'Other',
        transaction_reference: p.transactionReference || '',
      }));
      const total = roundCurrency(rows.reduce((s, r) => s + r.amount, 0));
      return {
        title: `Monthly EMI Collection Report${/^\d{4}-\d{2}$/.test(month) ? ` (${month})` : ''}`,
        subtitle: `Regular EMI collections only. Total: INR ${formatMoney(total)}`,
        columns: [
          { key: 'payment_date', label: 'Date', width: 13, pdfWidth: 56 },
          { key: 'customer_code', label: 'Cust ID', width: 12, pdfWidth: 46 },
          { key: 'customer_name', label: 'Customer', width: 18, pdfWidth: 74 },
          { key: 'device_name', label: 'Device', width: 15, pdfWidth: 64 },
          { key: 'imei', label: 'IMEI', width: 20, pdfWidth: 80, isText: true },
          { key: 'installment_number', label: 'Inst #', width: 8, pdfWidth: 32 },
          { key: 'amount', label: 'Amount', width: 12, pdfWidth: 52, isMoney: true },
          { key: 'payment_method', label: 'Method', width: 13, pdfWidth: 52 },
          { key: 'transaction_reference', label: 'Ref', width: 16, pdfWidth: 64 },
        ],
        rows,
      };
    }

    case 'pending-emi': {
      const insts = await prisma.emiInstallment.findMany({
        where: { tenantId, paymentStatus: { in: ['Pending', 'Partial'] } },
        include: {
          customer: true,
          emiAccount: { include: { device: true } },
        },
        orderBy: { dueDate: 'asc' },
      });
      const rows = insts.map((i) => ({
        customer_code: i.customer.customerCode,
        customer_name: i.customer.fullName,
        phone: i.customer.phone,
        device_name: i.emiAccount.device.deviceName,
        imei: i.emiAccount.device.imei,
        installment_number: i.installmentNumber,
        due_date: toDateStr(i.dueDate),
        emi_amount: toNumber(i.emiAmount),
        paid_amount: toNumber(i.paidAmount),
        balance_due: Math.max(0, roundCurrency(toNumber(i.emiAmount) - toNumber(i.paidAmount))),
        payment_status: i.paymentStatus,
      }));
      const total = roundCurrency(rows.reduce((s, r) => s + r.balance_due, 0));
      return {
        title: 'Pending EMI Report',
        subtitle: `Open pending/partial installments: ${rows.length} | Balance: INR ${formatMoney(total)}`,
        columns: [
          { key: 'customer_code', label: 'Cust ID', width: 12, pdfWidth: 46 },
          { key: 'customer_name', label: 'Customer', width: 18, pdfWidth: 72 },
          { key: 'phone', label: 'Phone', width: 14, pdfWidth: 56, isText: true },
          { key: 'device_name', label: 'Device', width: 15, pdfWidth: 62 },
          { key: 'imei', label: 'IMEI', width: 20, pdfWidth: 78, isText: true },
          { key: 'due_date', label: 'Due Date', width: 12, pdfWidth: 52 },
          { key: 'emi_amount', label: 'EMI Amt', width: 11, pdfWidth: 46, isMoney: true },
          { key: 'paid_amount', label: 'Paid', width: 11, pdfWidth: 44, isMoney: true },
          { key: 'balance_due', label: 'Balance', width: 11, pdfWidth: 46, isMoney: true },
          { key: 'payment_status', label: 'Status', width: 10, pdfWidth: 42 },
        ],
        rows,
      };
    }

    case 'overdue-emi': {
      const today = getTodayDateString();
      const insts = await prisma.emiInstallment.findMany({
        where: { tenantId, paymentStatus: 'Overdue' },
        include: {
          customer: true,
          emiAccount: { include: { device: true } },
        },
        orderBy: { dueDate: 'asc' },
      });
      const rows = insts.map((i) => {
        const due = toDateStr(i.dueDate);
        const daysLate = Math.round((parseDateUTC(today) - parseDateUTC(due)) / 86400000);
        return {
          customer_code: i.customer.customerCode,
          customer_name: i.customer.fullName,
          phone: i.customer.phone,
          device_name: i.emiAccount.device.deviceName,
          imei: i.emiAccount.device.imei,
          due_date: due,
          days_overdue: daysLate,
          emi_amount: toNumber(i.emiAmount),
          paid_amount: toNumber(i.paidAmount),
          balance_due: Math.max(0, roundCurrency(toNumber(i.emiAmount) - toNumber(i.paidAmount))),
        };
      });
      const total = roundCurrency(rows.reduce((s, r) => s + r.balance_due, 0));
      return {
        title: 'Overdue EMI Report',
        subtitle: `Overdue installments: ${rows.length} | Total Overdue: INR ${formatMoney(total)}`,
        columns: [
          { key: 'customer_code', label: 'Cust ID', width: 12, pdfWidth: 46 },
          { key: 'customer_name', label: 'Customer', width: 18, pdfWidth: 72 },
          { key: 'phone', label: 'Phone', width: 14, pdfWidth: 56, isText: true },
          { key: 'device_name', label: 'Device', width: 15, pdfWidth: 62 },
          { key: 'imei', label: 'IMEI', width: 20, pdfWidth: 78, isText: true },
          { key: 'due_date', label: 'Due Date', width: 12, pdfWidth: 52 },
          { key: 'days_overdue', label: 'Days Late', width: 10, pdfWidth: 40 },
          { key: 'emi_amount', label: 'EMI Amt', width: 11, pdfWidth: 46, isMoney: true },
          { key: 'paid_amount', label: 'Paid', width: 11, pdfWidth: 44, isMoney: true },
          { key: 'balance_due', label: 'Overdue', width: 11, pdfWidth: 46, isMoney: true },
        ],
        rows,
      };
    }

    case 'bounces': {
      const bounces = await prisma.emiBounce.findMany({
        where: { tenantId },
        include: { customer: true, device: true, bouncePayments: { select: { amount: true } } },
        orderBy: { bounceDate: 'desc' },
      });
      const rows = bounces.map((b) => ({
        customer_code: b.customer.customerCode,
        customer_name: b.customer.fullName,
        device_name: b.device.deviceName,
        imei: b.device.imei,
        bounce_date: toDateStr(b.bounceDate),
        overdue_days: b.overdueDays || 0,
        previous_amount: toNumber(b.previousBounceAmount),
        new_charge: toNumber(b.newBounceAmount) || toNumber(b.bounceAmount),
        penalty_amount: toNumber(b.penaltyAmount),
        total_bounce_amount: toNumber(b.totalBounceAmount),
        outstanding_amount: getRowOutstanding(b),
        status: b.status,
        bounce_reason: b.bounceReason,
      }));
      const activeRows = bounces.filter((b) => b.status !== 'Reversed');
      const totalCharges = roundCurrency(activeRows.reduce((s, b) => s + getIncrementalCharge(b), 0));
      const totalPending = roundCurrency(activeRows.reduce((s, b) => s + getRowOutstanding(b), 0));
      return {
        title: 'EMI Bounce Report',
        subtitle: `Active bounces: ${activeRows.length} | Charges: INR ${formatMoney(totalCharges)} | Pending: INR ${formatMoney(totalPending)}`,
        columns: [
          { key: 'customer_code', label: 'Cust ID', width: 11, pdfWidth: 42 },
          { key: 'customer_name', label: 'Customer', width: 16, pdfWidth: 62 },
          { key: 'imei', label: 'IMEI', width: 18, pdfWidth: 68, isText: true },
          { key: 'bounce_date', label: 'Charge Date', width: 12, pdfWidth: 48 },
          { key: 'overdue_days', label: 'Days', width: 7, pdfWidth: 28 },
          { key: 'previous_amount', label: 'Prev Amt', width: 10, pdfWidth: 40, isMoney: true },
          { key: 'new_charge', label: 'New Chg', width: 10, pdfWidth: 40, isMoney: true },
          { key: 'total_bounce_amount', label: 'Total', width: 10, pdfWidth: 42, isMoney: true },
          { key: 'outstanding_amount', label: 'Pending', width: 10, pdfWidth: 42, isMoney: true },
          { key: 'status', label: 'Status', width: 9, pdfWidth: 38 },
          { key: 'bounce_reason', label: 'Reason', width: 18, pdfWidth: 64 },
        ],
        rows,
      };
    }

    case 'customer-outstanding': {
      const customers = await prisma.customer.findMany({
        where: { tenantId },
        include: {
          devices: true,
          installments: true,
          emiBounces: { include: { bouncePayments: { select: { amount: true } } } },
        },
      });
      const rows = customers
        .map((c) => {
          const totalEmi = roundCurrency(c.installments.reduce((s, i) => s + toNumber(i.emiAmount), 0));
          const emiPaid = roundCurrency(c.installments.reduce((s, i) => s + toNumber(i.paidAmount), 0));
          const emiOutstanding = Math.max(0, roundCurrency(totalEmi - emiPaid));
          const emiOverdue = roundCurrency(
            c.installments
              .filter((i) => i.paymentStatus === 'Overdue')
              .reduce((s, i) => s + Math.max(0, toNumber(i.emiAmount) - toNumber(i.paidAmount)), 0)
          );
          const bounceDue = roundCurrency(
            c.emiBounces
              .filter((b) => b.status === 'Pending')
              .reduce((s, b) => s + getRowOutstanding(b), 0)
          );
          return {
            customer_code: c.customerCode,
            customer_name: c.fullName,
            phone: c.phone,
            device_count: c.devices.length,
            total_emi: totalEmi,
            emi_paid: emiPaid,
            emi_outstanding: emiOutstanding,
            emi_overdue: emiOverdue,
            bounce_due: bounceDue,
            total_combined_due: roundCurrency(emiOutstanding + bounceDue),
          };
        })
        .sort((a, b) => b.total_combined_due - a.total_combined_due);
      const totalCombined = roundCurrency(rows.reduce((s, r) => s + r.total_combined_due, 0));
      return {
        title: 'Customer Outstanding Balance Report',
        subtitle: `Combined EMI + Bounce Due across ${rows.length} customers: INR ${formatMoney(totalCombined)}`,
        columns: [
          { key: 'customer_code', label: 'Cust ID', width: 12, pdfWidth: 46 },
          { key: 'customer_name', label: 'Customer', width: 18, pdfWidth: 74 },
          { key: 'phone', label: 'Phone', width: 14, pdfWidth: 56, isText: true },
          { key: 'device_count', label: 'Devices', width: 8, pdfWidth: 34 },
          { key: 'total_emi', label: 'Total EMI', width: 12, pdfWidth: 52, isMoney: true },
          { key: 'emi_paid', label: 'EMI Paid', width: 12, pdfWidth: 50, isMoney: true },
          { key: 'emi_outstanding', label: 'EMI Due', width: 12, pdfWidth: 52, isMoney: true },
          { key: 'emi_overdue', label: 'Overdue', width: 12, pdfWidth: 50, isMoney: true },
          { key: 'bounce_due', label: 'Bounce Due', width: 12, pdfWidth: 50, isMoney: true },
          { key: 'total_combined_due', label: 'Total Due', width: 13, pdfWidth: 54, isMoney: true },
        ],
        rows,
      };
    }

    case 'device-sales': {
      const accounts = await prisma.emiAccount.findMany({
        where: { tenantId },
        include: { customer: true, device: true },
        orderBy: { startDate: 'desc' },
      });
      const rows = accounts.map((a) => ({
        sale_date: toDateStr(a.startDate),
        loan_id: a.customer.loanId,
        customer_name: a.customer.fullName,
        device_name: a.device.deviceName,
        imei: a.device.imei,
        device_price: toNumber(a.devicePrice),
        down_payment: toNumber(a.downPayment),
        remaining_amount: toNumber(a.remainingAmount),
        monthly_emi: toNumber(a.monthlyEmiAmount),
        duration_months: a.durationMonths,
      }));
      const totalSales = roundCurrency(rows.reduce((s, r) => s + r.device_price, 0));
      const totalDown = roundCurrency(rows.reduce((s, r) => s + r.down_payment, 0));
      return {
        title: 'Device Sales Report',
        subtitle: `Devices sold: ${rows.length} | Gross Value: INR ${formatMoney(totalSales)} | Down Payments: INR ${formatMoney(totalDown)}`,
        columns: [
          { key: 'sale_date', label: 'Sale Date', width: 12, pdfWidth: 50 },
          { key: 'loan_id', label: 'Loan ID', width: 15, pdfWidth: 62 },
          { key: 'customer_name', label: 'Customer', width: 18, pdfWidth: 72 },
          { key: 'device_name', label: 'Device', width: 17, pdfWidth: 68 },
          { key: 'imei', label: 'IMEI', width: 20, pdfWidth: 78, isText: true },
          { key: 'device_price', label: 'Price', width: 12, pdfWidth: 48, isMoney: true },
          { key: 'down_payment', label: 'Down Pmt', width: 12, pdfWidth: 46, isMoney: true },
          { key: 'remaining_amount', label: 'Financed', width: 12, pdfWidth: 48, isMoney: true },
          { key: 'duration_months', label: 'Months', width: 8, pdfWidth: 34 },
        ],
        rows,
      };
    }

    case 'customer-statement': {
      if (!customerId) throw new AppError(400, 'customerId query parameter is required');
      const cust = await prisma.customer.findFirst({ where: { id: customerId, tenantId } });
      if (!cust) throw new AppError(404, 'Customer not found');
      const insts = await prisma.emiInstallment.findMany({
        where: { customerId, tenantId },
        include: { emiAccount: { include: { device: true } } },
        orderBy: [{ emiAccountId: 'desc' }, { installmentNumber: 'asc' }],
      });
      const rows = insts.map((i) => ({
        device_name: i.emiAccount.device.deviceName,
        imei: i.emiAccount.device.imei,
        installment_number: i.installmentNumber,
        due_date: toDateStr(i.dueDate),
        emi_amount: toNumber(i.emiAmount),
        paid_amount: toNumber(i.paidAmount),
        balance_due: Math.max(0, roundCurrency(toNumber(i.emiAmount) - toNumber(i.paidAmount))),
        payment_status: i.paymentStatus,
        payment_date: i.paymentDate ? i.paymentDate.toISOString().slice(0, 10) : '',
      }));
      const totalPaid = roundCurrency(rows.reduce((s, r) => s + r.paid_amount, 0));
      const totalPending = roundCurrency(rows.reduce((s, r) => s + r.balance_due, 0));
      return {
        title: `EMI Statement — ${cust.fullName} (${cust.loanId})`,
        subtitle: `Phone: ${cust.phone} | Paid: INR ${formatMoney(totalPaid)} | Pending: INR ${formatMoney(totalPending)}`,
        columns: [
          { key: 'device_name', label: 'Device', width: 17, pdfWidth: 70 },
          { key: 'imei', label: 'IMEI', width: 20, pdfWidth: 82, isText: true },
          { key: 'installment_number', label: 'Inst #', width: 8, pdfWidth: 34 },
          { key: 'due_date', label: 'Due Date', width: 12, pdfWidth: 54 },
          { key: 'emi_amount', label: 'EMI Amt', width: 12, pdfWidth: 50, isMoney: true },
          { key: 'paid_amount', label: 'Paid', width: 12, pdfWidth: 48, isMoney: true },
          { key: 'balance_due', label: 'Balance', width: 12, pdfWidth: 50, isMoney: true },
          { key: 'payment_status', label: 'Status', width: 10, pdfWidth: 44 },
          { key: 'payment_date', label: 'Paid Date', width: 12, pdfWidth: 54 },
        ],
        rows,
      };
    }

    default:
      throw new AppError(404, `Unknown report type: ${rawType}`);
  }
}

async function sendExcel(res, report, filenameBase, businessName = env.business.name) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = businessName;
  workbook.created = new Date();
  const sheet = workbook.addWorksheet(report.title.slice(0, 31));

  sheet.mergeCells(1, 1, 1, report.columns.length);
  const titleCell = sheet.getCell(1, 1);
  titleCell.value = `${businessName} — ${report.title}`;
  titleCell.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left' };
  sheet.getRow(1).height = 28;

  sheet.mergeCells(2, 1, 2, report.columns.length);
  const subCell = sheet.getCell(2, 1);
  subCell.value = `${report.subtitle}  |  Generated: ${new Date().toISOString().slice(0, 19).replace('T', ' ')}`;
  subCell.font = { italic: true, size: 10, color: { argb: 'FF475569' } };
  sheet.getRow(2).height = 20;

  const headerRow = sheet.addRow(report.columns.map((c) => c.label));
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E40AF' } };
  headerRow.height = 22;

  report.columns.forEach((col, idx) => {
    sheet.getColumn(idx + 1).width = col.width || 16;
    if (col.isText) sheet.getColumn(idx + 1).numFmt = '@';
  });

  for (const row of report.rows) {
    const added = sheet.addRow(
      report.columns.map((c) => {
        const val = row[c.key];
        if (c.isText) return val !== null && val !== undefined ? String(val) : '';
        if (c.isMoney) return Number(val || 0);
        return val !== null && val !== undefined ? val : '';
      })
    );
    report.columns.forEach((c, idx) => {
      if (c.isMoney) added.getCell(idx + 1).numFmt = '#,##0.00';
      else if (c.isText) added.getCell(idx + 1).numFmt = '@';
    });
  }

  sheet.views = [{ state: 'frozen', ySplit: 3 }];
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filenameBase}.xlsx"`);
  await workbook.xlsx.write(res);
  res.end();
}

function sendPdf(res, report, filenameBase, businessName = env.business.name) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 28 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filenameBase}.pdf"`);
  doc.pipe(res);

  const usableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const rawTotalWidth = report.columns.reduce((s, c) => s + (c.pdfWidth || 60), 0);
  const scale = usableWidth / rawTotalWidth;
  const colWidths = report.columns.map((c) => (c.pdfWidth || 60) * scale);

  const drawHeader = () => {
    doc.rect(doc.page.margins.left, doc.page.margins.top, usableWidth, 44).fill('#0f172a');
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(14).text(`${businessName} — ${report.title}`, doc.page.margins.left + 12, doc.page.margins.top + 8, { width: usableWidth - 24 });
    doc.fillColor('#cbd5e1').font('Helvetica').fontSize(8.5).text(`${report.subtitle}  |  Generated: ${new Date().toISOString().slice(0, 19).replace('T', ' ')}`, doc.page.margins.left + 12, doc.page.margins.top + 27, { width: usableWidth - 24 });

    const y = doc.page.margins.top + 54;
    doc.rect(doc.page.margins.left, y, usableWidth, 20).fill('#1e40af');
    let x = doc.page.margins.left;
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(7.5);
    report.columns.forEach((col, i) => {
      doc.text(col.label, x + 4, y + 6, { width: colWidths[i] - 8, ellipsis: true });
      x += colWidths[i];
    });
    return y + 20;
  };

  let y = drawHeader();
  const rowHeight = 18;
  report.rows.forEach((row, idx) => {
    if (y + rowHeight > doc.page.height - doc.page.margins.bottom - 16) {
      doc.addPage();
      y = drawHeader();
    }
    if (idx % 2 === 1) doc.rect(doc.page.margins.left, y, usableWidth, rowHeight).fill('#f8fafc');
    let x = doc.page.margins.left;
    doc.fillColor('#1e293b').font('Helvetica').fontSize(7.5);
    report.columns.forEach((col, i) => {
      const text = col.isMoney ? formatMoney(row[col.key]) : row[col.key] !== null && row[col.key] !== undefined ? String(row[col.key]) : '';
      doc.text(text, x + 4, y + 5, { width: colWidths[i] - 8, height: rowHeight - 4, ellipsis: true, lineBreak: false, align: col.isMoney ? 'right' : 'left' });
      x += colWidths[i];
    });
    doc.moveTo(doc.page.margins.left, y + rowHeight).lineTo(doc.page.margins.left + usableWidth, y + rowHeight).strokeColor('#e2e8f0').lineWidth(0.5).stroke();
    y += rowHeight;
  });

  if (report.rows.length === 0) {
    doc.fillColor('#64748b').font('Helvetica-Oblique').fontSize(10).text('No records found.', doc.page.margins.left + 8, y + 14);
  }
  doc.end();
}

router.get(
  '/:reportType',
  asyncHandler(async (req, res) => {
    const { reportType } = req.params;
    const format = String(req.query.format || 'json').toLowerCase();
    const report = await fetchReportData(reportType, req.query, req.tenantId);
    const filenameBase = `${reportType}-${new Date().toISOString().slice(0, 10)}`;

    const businessName = req.tenant?.businessName || env.business.name;
    if (format === 'xlsx' || format === 'excel') return sendExcel(res, report, filenameBase, businessName);
    if (format === 'pdf') return sendPdf(res, report, filenameBase, businessName);
    res.json({ success: true, data: report });
  })
);

module.exports = router;
