const express = require('express');
const PDFDocument = require('pdfkit');
const { prisma } = require('../db/prisma');
const { asyncHandler } = require('../utils/errors');
const { getSystemSettings } = require('../services/settingsService');

const router = express.Router();

// GET /api/help/support — Public read-only support & fixed bounce info
router.get(
  '/support',
  asyncHandler(async (_req, res) => {
    const settings = await getSystemSettings(prisma);
    res.json({
      success: true,
      data: settings,
    });
  })
);

function buildGuideSections(fixedAmt, settings) {
  const amtText = `INR ${Number(fixedAmt || 600).toFixed(2)}`;
  return [
    {
      num: '1',
      title: 'Getting Started & Login Guide',
      intro: 'Follow these simple steps to open the website and sign in safely.',
      steps: [
        'Open the website link provided by your administrator in any browser (Chrome, Edge, Safari, or mobile browser).',
        'On the Business Login page (/login), enter your Username / Login ID (for example: business001) or your registered Email Address.',
        'Enter your Password carefully. Click the eye icon if you want to check what you typed.',
        'Click "Sign In to Business Workspace" to open your private dashboard.',
        'To log out securely, click the Menu icon (three lines) at the top-left corner, scroll to the bottom of the left drawer, and click "Logout". Always log out on shared computers.',
        'Forgot your password? Contact your Business Admin or the Platform Support team listed at the end of this guide. Your password is stored encrypted and can only be reset.',
        'Account inactive, blocked, or expired? You will see a clear message on the login screen. Do not worry—your customer and payment data is completely safe. Contact support or Super Admin to reactivate or renew your account.',
      ],
    },
    {
      num: '2',
      title: 'Dashboard Overview',
      intro: 'The Dashboard gives you a live summary of your business finances the moment you log in.',
      steps: [
        'Total Customers: Total number of customers registered under your business account.',
        'Total Devices: Total financed devices recorded with unique IMEI numbers.',
        'Total EMI Accounts: Number of active and completed EMI loan plans.',
        'Total EMI Collected: Total regular EMI payments received so far (does NOT include bounce recovery payments).',
        'Total Pending EMI: Remaining unpaid EMI balance across all active and upcoming installments.',
        'Total Overdue EMI: Unpaid EMI balance whose due date has already passed.',
        'Total Bounce Amount & Pending Bounce: Total bounce charges created and the unpaid portion still to collect.',
        'Charts & Aging Filters: View Monthly EMI Collection, Paid vs Pending EMI, Monthly Bounce Report, Monthly Revenue Statistics, and filter overdue customers (15+, 30+, 45+, 60+ days late).',
      ],
    },
    {
      num: '3',
      title: 'Customer Management',
      intro: 'Use the Customers menu to add, search, view, edit, and manage customers and guarantors.',
      steps: [
        'Click the Menu icon (three lines) -> "Add Customer" (or click the "Add Customer" button on the Customer List page).',
        'Section A - Loan & Customer Details: Enter a unique manual Loan ID (example: LN-2026-001), Customer Name, Customer Phone Number, Device Name, Customer IMEI Number, optional Alternate Phone, Address, and Notes.',
        'Section B - Guarantor Details (Optional): Enter Guarantor Name, Phone Number, Relationship (select from Father, Mother, Brother, Sister, Husband, Wife, Son, Daughter, Friend, Relative, or Other), Device Name, and Guarantor IMEI Number. Guarantor details stay separate from customer details.',
        'Section C - EMI & Documents: Enter Device Price, Down Payment (Remaining Amount calculates automatically), EMI Duration (Months), Monthly EMI Amount (or click the suggested amount), Start Date, and monthly Due Day (1-31).',
        'Upload optional verification documents right inside Section C or later from the Customer Details -> Documents tab.',
        'Click "Save Customer & Loan". The system automatically creates the monthly EMI installment schedule.',
        'Customer List columns show Loan ID, Customer Name, Phone Number, IMEI Number, Device Name, Down Payment, Remaining Amount, Monthly EMI Amount, EMI Start Date, EMI Duration, EMI Due Date, Total EMI Due Amount, Total EMI Bounce Amount, Total Outstanding Amount, Payment Status, and Actions.',
        'Use the search bar to search by Loan ID, Customer Name, Phone, Guarantor Name/Phone, or IMEI. Click the eye icon to view details, pencil icon to edit, or trash icon to delete (with confirmation).',
      ],
    },
    {
      num: '4',
      title: 'EMI Management & Schedules',
      intro: 'Every customer loan generates a monthly schedule that tracks Paid, Partial, Pending, and Overdue installments.',
      steps: [
        'Go to Menu -> "EMI Management" to view all monthly installments, filter by status (Paid / Partial / Pending / Overdue), or filter by month.',
        'Due dates repeat automatically each month on the selected Due Day (clamped safely for short months like February).',
        'When a due date passes and the installment is not fully paid, the system automatically marks it as "Overdue".',
        'Open any customer (click View) -> "EMI Details" tab to see every installment side by side with EMI Amount, Paid, EMI Due, Bounce Due, and Total Due.',
        'Inside Customer Details, the 3 summary cards clearly separate: Total EMI Due, Total Bounce Due (excludes paid & waived), and Grand Total Outstanding = Total EMI Due + Total Unpaid Bounce Due.',
        'You can also add another device EMI plan for an existing customer using the "Add Device EMI" button on their details page.',
      ],
    },
    {
      num: '5',
      title: 'EMI Payment Management',
      intro: 'Record full or partial EMI payments cleanly with full transaction history.',
      steps: [
        'From "EMI Management" or Customer Details -> "EMI Details" tab, click the "Pay" button next to any unpaid or partial installment.',
        'Enter the Payment Amount (you may enter a smaller amount for a partial payment—the remaining balance stays open automatically).',
        'Choose Payment Date, Payment Method (UPI, Cash, Bank Transfer, Card, Cheque, or Other), and optional Transaction Reference / ID.',
        'Click "Record Payment". Balances update immediately across the Dashboard, Customer List, and Customer Details.',
        'To view past payments, open Menu -> "EMI Payments" or Customer Details -> "Payment History" tab. Regular EMI payments and Bounce recovery payments are always displayed in separate tables.',
        'To download or print a customer statement, open Customer Details and click "PDF", "Excel", or "Print" at the top right.',
      ],
    },
    {
      num: '6',
      title: `Fixed Bounce Charge System (${amtText})`,
      intro: `The system uses a simple fixed bounce charge of ${amtText} per eligible bounced EMI installment.`,
      steps: [
        `When an unpaid or partially paid EMI installment passes its due date, one fixed bounce charge of ${amtText} is generated for that installment.`,
        `There are NO recurring 15-day increases. Even if an installment stays overdue for 30, 60, or 90 days, the bounce charge for that installment stays fixed at ${amtText}.`,
        `If multiple monthly installments remain unpaid, each eligible overdue installment receives its own ${amtText} bounce charge separately (for example: 2 bounced installments = ${`INR ${(fixedAmt * 2).toFixed(2)}`}).`,
        'If an installment is fully paid before it becomes overdue, NO bounce charge is generated.',
        'The system prevents duplicate bounce charges for the same installment, even after server restarts or scheduled checks.',
        'Bounce charges are always kept separate from EMI principal amounts. Grand Total Outstanding = Total EMI Due Amount + Total Unpaid Bounce Amount.',
        'To collect a bounce payment, go to Menu -> "EMI Bounce Management", click the card icon on a Pending bounce row, enter amount/date/method/reference, and save. Paid and waived bounce charges are excluded from Total Bounce Due.',
      ],
    },
    {
      num: '7',
      title: 'Customer Documents (Camera, Gallery & PDF)',
      intro: 'All sensitive customer documents are encrypted with AES-256-GCM and kept strictly private to your business account.',
      steps: [
        'Supported documents: PAN Card, Aadhaar Card (Front & Back), Customer Photo, Guarantor Photo, Cheque, and Agreement.',
        'Every document card gives you three working buttons: "Camera" (capture using phone/laptop camera with retake & front/rear camera support), "Gallery" (choose JPG, JPEG, or PNG image), and "PDF" (upload PDF documents).',
        'Upload documents either while adding a new customer or later from Customer Details -> "Documents" tab.',
        'After upload, you can preview images/PDFs, download with authentication, replace an outdated file, or delete a file (with confirmation).',
        'Documents are never exposed through public URLs and can only be opened by logged-in users of your business account.',
      ],
    },
    {
      num: '8',
      title: 'Reports & Downloads',
      intro: 'Generate accurate, ready-to-share business reports directly from live PostgreSQL records.',
      steps: [
        'Open Menu -> "Reports" to view all 7 reports: All Customers, Monthly EMI Collection, Pending EMI, Overdue EMI, Bounce Report, Customer Outstanding Balance, and Device Sales Report.',
        'Select the Collection Month when generating the Monthly EMI Collection report.',
        'Click "View" to preview any report right inside the page.',
        'Click "PDF" or "Excel" to download. Phone numbers and IMEI numbers are exported strictly as text so Excel never corrupts digits.',
        'All exported reports automatically carry your Business Name and exclude data from any other business.',
      ],
    },
    {
      num: '9',
      title: 'Super Admin & Multi-Tenant Business Accounts',
      intro: 'Each business operates inside its own private, completely isolated workspace.',
      steps: [
        'The Platform Super Admin signs in at /super-admin/login and creates Business Accounts under "Business Account Management".',
        'Each business receives its own unique Business ID (for example BIZ-0001), Tenant ID, Username / Login ID, Password, Start Date, and Expiry Date.',
        'Business Account 1 and Business Account 2 use the same website link (/login), yet each sees ONLY its own customers, guarantors, EMIs, payments, bounces, documents, and reports.',
        'No business user can ever view another business\'s data or access the Super Admin panel.',
        `The Super Admin also manages the global Fixed EMI Bounce Charge (currently ${amtText}) and Help & Support contact details inside "Platform Settings".`,
        'If a business subscription expires or is deactivated/blocked by Super Admin, login is paused cleanly with an informative message until reactivated or renewed—no data is deleted.',
      ],
    },
    {
      num: '10',
      title: 'Frequently Asked Questions (FAQ)',
      intro: 'Quick answers to common everyday questions.',
      steps: [
        'Q: I cannot log in. What should I do?  A: Check your username/email and password carefully (passwords are case-sensitive). If you forgot your password or see an inactive/expired message, contact your admin or Support below.',
        'Q: How can I add a new customer?  A: Open Menu -> "Add Customer", complete Sections A, B (optional guarantor), and C (EMI & documents), then click "Save Customer & Loan".',
        'Q: How can I correct customer or guarantor info?  A: Open the Customer List, click the pencil icon to edit customer/device/guarantor info, or click View -> "Guarantor Information" -> "Edit Guarantor".',
        'Q: How can I collect a partial EMI payment?  A: Click "Pay" on the installment, type the partial amount received (less than the installment amount), and save. The remaining balance stays pending automatically.',
        `Q: Why is a bounce charge showing?  A: An unpaid or partially paid installment passed its due date, so one fixed ${amtText} bounce charge was applied. Paying the bounce marks it Paid and sets its unpaid balance to INR 0.00.`,
        'Q: How can I download a report?  A: Open Menu -> "Reports", choose the report (and month if needed), then click "PDF" or "Excel".',
        'Q: What happens when my subscription expires?  A: Login and API access pause temporarily with an expiry message. All records remain safe until the Super Admin extends your expiry date.',
      ],
    },
    {
      num: '11',
      title: 'Important Security Guidelines',
      intro: 'Keep your business data and customer documents safe at all times.',
      steps: [
        'Never share your login password with unauthorized people.',
        'Always click "Logout" after finishing work on a shared computer or mobile device.',
        'Keep customer PAN, Aadhaar, photo, cheque, and agreement files strictly confidential.',
        'Double-check payment amounts, payment methods, and transaction references before saving.',
        'Contact your administrator or Platform Support immediately if you notice any suspicious activity or incorrect record.',
      ],
    },
    {
      num: '12',
      title: 'Help & Support Contact Details',
      intro: settings.supportNote || 'Reach out to our support team for login assistance, resets, or subscription renewals.',
      steps: [
        `Phone: ${settings.supportPhone || 'Not configured'}`,
        `Email: ${settings.supportEmail || 'Not configured'}`,
        `WhatsApp: ${settings.supportWhatsapp || 'Not configured'}`,
        `Working Hours: ${settings.supportHours || 'Not configured'}`,
        `Office Address: ${settings.supportAddress || 'Not configured'}`,
      ],
    },
  ];
}

// GET /api/help/user-guide.pdf — Downloadable branded PDF User Manual
router.get(
  '/user-guide.pdf',
  asyncHandler(async (_req, res) => {
    const settings = await getSystemSettings(prisma);
    const sections = buildGuideSections(settings.fixedBounceAmount, settings);

    const doc = new PDFDocument({ size: 'A4', margin: 42, bufferPages: true });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="FinTrack-EMI-User-Manual.pdf"');
    doc.pipe(res);

    const pageW = doc.page.width - doc.page.margins.left - doc.page.margins.right;

    // Cover Page
    doc.rect(0, 0, doc.page.width, 230).fill('#0f172a');
    doc.fillColor('#93c5fd').font('Helvetica-Bold').fontSize(11).text('FINTRACK EMI MANAGEMENT SYSTEM', 42, 62);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(26).text('User Manual & Complete Guide', 42, 86, { width: pageW });
    doc.fillColor('#cbd5e1').font('Helvetica').fontSize(12).text(
      'A simple, step-by-step handbook for Business Owners, Staff Members, and Administrators.',
      42,
      132,
      { width: pageW - 30 }
    );
    doc.fillColor('#e2e8f0').font('Helvetica').fontSize(9.5).text(
      `Version: Multi-Tenant SaaS  |  Fixed Bounce Charge: INR ${Number(settings.fixedBounceAmount).toFixed(2)}  |  Generated: ${new Date().toISOString().slice(0, 10)}`,
      42,
      188
    );

    // Table of Contents on Cover Page
    doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(15).text('Table of Contents', 42, 266);
    doc.moveTo(42, 286).lineTo(42 + pageW, 286).strokeColor('#cbd5e1').lineWidth(1).stroke();

    let tocY = 300;
    for (const sec of sections) {
      doc.fillColor('#1e40af').font('Helvetica-Bold').fontSize(10.5).text(`${sec.num}.`, 48, tocY, { width: 24 });
      doc.fillColor('#1e293b').font('Helvetica').fontSize(10.5).text(sec.title, 74, tocY, { width: pageW - 40 });
      tocY += 22;
    }

    // Quick Support Box at bottom of cover
    const boxY = Math.max(tocY + 24, 620);
    doc.roundedRect(42, boxY, pageW, 92, 6).fill('#f1f5f9');
    doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(10.5).text('Need Help or Password Reset?', 56, boxY + 14);
    doc.fillColor('#334155').font('Helvetica').fontSize(9.5)
      .text(`Phone: ${settings.supportPhone || '-'}    |    Email: ${settings.supportEmail || '-'}`, 56, boxY + 34)
      .text(`WhatsApp: ${settings.supportWhatsapp || '-'}    |    Hours: ${settings.supportHours || '-'}`, 56, boxY + 50)
      .text(`Address: ${settings.supportAddress || '-'}`, 56, boxY + 66, { width: pageW - 28 });

    // Content Pages
    doc.addPage();
    let y = doc.page.margins.top;

    const ensureSpace = (needed = 60) => {
      if (y + needed > doc.page.height - doc.page.margins.bottom - 20) {
        doc.addPage();
        y = doc.page.margins.top;
      }
    };

    for (const sec of sections) {
      ensureSpace(95);
      doc.roundedRect(42, y, pageW, 28, 4).fill('#1e3a8a');
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(12.5).text(`${sec.num}. ${sec.title}`, 54, y + 7, { width: pageW - 24 });
      y += 38;

      if (sec.intro) {
        doc.fillColor('#475569').font('Helvetica-Oblique').fontSize(9.5).text(sec.intro, 44, y, { width: pageW - 8 });
        y = doc.y + 8;
      }

      sec.steps.forEach((step, idx) => {
        ensureSpace(44);
        const isQA = step.startsWith('Q: ');
        const prefix = isQA ? '' : `${idx + 1}. `;
        const text = `${prefix}${step}`;
        doc.fillColor('#0f172a').font(isQA ? 'Helvetica-Bold' : 'Helvetica').fontSize(9.5);
        if (isQA) {
          const [qPart, aPart] = step.split('  A: ');
          doc.fillColor('#1e3a8a').font('Helvetica-Bold').fontSize(9.5).text(qPart, 48, y, { width: pageW - 12 });
          y = doc.y + 2;
          doc.fillColor('#334155').font('Helvetica').fontSize(9.5).text(`A: ${aPart || ''}`, 56, y, { width: pageW - 20 });
        } else {
          doc.fillColor('#1e293b').font('Helvetica').fontSize(9.5).text(text, 48, y, { width: pageW - 12, lineGap: 2 });
        }
        y = doc.y + 6;
      });

      y += 12;
    }

    // Add page numbers footer
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i += 1) {
      doc.switchToPage(i);
      doc.fillColor('#94a3b8').font('Helvetica').fontSize(8).text(
        `FinTrack EMI User Manual  •  Page ${i + 1} of ${range.count}`,
        42,
        doc.page.height - 28,
        { width: pageW, align: 'center' }
      );
    }

    doc.end();
  })
);

module.exports = router;
