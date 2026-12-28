import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  Download,
  Printer,
  Search,
  ChevronDown,
  ChevronUp,
  LogIn,
  LayoutDashboard,
  Users,
  CalendarClock,
  CreditCard,
  AlertOctagon,
  FolderLock,
  FileBarChart2,
  ShieldCheck,
  HelpCircle,
  Lock,
  Phone,
  Mail,
  MessageCircle,
  Clock,
  MapPin,
  ArrowLeft,
  Camera,
  Image as ImageIcon,
  FileText,
  CheckCircle2,
  Wallet,
} from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import { formatCurrency } from '../utils/format';

const TOC_ITEMS = [
  { id: 'login', label: '1. User Login Guide', icon: LogIn },
  { id: 'dashboard', label: '2. Dashboard Guide', icon: LayoutDashboard },
  { id: 'customers', label: '3. Customer Management', icon: Users },
  { id: 'emi', label: '4. EMI Management', icon: CalendarClock },
  { id: 'payments', label: '5. EMI Payment Management', icon: CreditCard },
  { id: 'bounces', label: '6. Fixed Bounce Management', icon: AlertOctagon },
  { id: 'documents', label: '7. Customer Documents', icon: FolderLock },
  { id: 'reports', label: '8. Reports & Records', icon: FileBarChart2 },
  { id: 'multitenant', label: '9. Super Admin & Accounts', icon: ShieldCheck },
  { id: 'faq', label: '10. Frequently Asked Questions', icon: HelpCircle },
  { id: 'security', label: '11. Security Guidelines', icon: Lock },
  { id: 'support', label: '12. Help & Support', icon: Phone },
];

function buildFaqs(fixedAmt) {
  const amt = formatCurrency(fixedAmt);
  return [
    {
      q: 'I cannot log in. What should I do?',
      a: 'First double-check your Username / Login ID (or Email) and Password—passwords are case-sensitive. If you forgot your password, contact your Business Admin or Platform Support in Section 12 below. If you see an Inactive, Blocked, or Expired message, ask the Super Admin to reactivate or renew your subscription.',
    },
    {
      q: 'How can I add a new customer?',
      a: 'Click the hamburger Menu icon (☰) at the top-left, choose "Add Customer" (or click the "Add Customer" button on the Customers page). Fill in Section A (Loan & Customer Details), optional Section B (Guarantor Details), and Section C (EMI Terms & Documents), then click "Save Customer & Loan".',
    },
    {
      q: 'How can I correct customer or guarantor information?',
      a: 'Open the Customer List, find the customer using the Search bar, and click the Pencil (Edit) icon to update customer, device, Loan ID, or guarantor information. You can also click the Eye (View) icon, open the "Guarantor Information" tab, and click "Edit Guarantor".',
    },
    {
      q: 'How can I collect an EMI payment or a partial payment?',
      a: 'Go to "EMI Management" or open Customer Details → "EMI Details" tab, and click the "Pay" button on the installment. Enter the amount received (for a partial payment, enter a smaller amount than the installment due). Choose Payment Date, Method (UPI, Cash, Bank Transfer, Card, Cheque, Other), optional Transaction Reference, and click "Record Payment". The remaining balance updates automatically.',
    },
    {
      q: `Why is a ${amt} bounce charge showing on a customer?`,
      a: `When an unpaid or partially paid EMI installment passes its due date, one fixed bounce charge of ${amt} is applied to that installment. It does not increase every 15 days. Once the customer pays the bounce charge in "EMI Bounce Management", it is marked Paid and its unpaid balance becomes ₹0.00.`,
    },
    {
      q: 'How can I download a report in PDF or Excel?',
      a: 'Open Menu (☰) → "Reports". Choose the report you need (for Monthly EMI Collection, select the month first). Click "View" to preview it on screen, or click "PDF" / "Excel" to download. Phone numbers and IMEI numbers are saved strictly as text in Excel.',
    },
    {
      q: 'What happens when my business subscription expires?',
      a: 'Login and access to protected APIs pause automatically and display an expiry message. All of your customer records, EMI histories, payments, bounces, and encrypted documents stay 100% safe in PostgreSQL. Once the Super Admin extends your expiry date, you can sign in immediately with all data intact.',
    },
    {
      q: 'Can another business account see my customers or documents?',
      a: 'No. Every business account has its own unique Tenant ID and strict database isolation. Documents are encrypted with AES-256-GCM inside private tenant-only folders. One business can never view or modify another business’s customers, EMIs, payments, bounces, documents, or reports.',
    },
  ];
}

function SectionCard({ id, num, title, icon: Icon, subtitle, children }) {
  return (
    <section
      id={id}
      className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden scroll-mt-24 break-inside-avoid"
    >
      <div className="bg-slate-900 text-white px-5 sm:px-6 py-4 flex items-center gap-3">
        <div className="w-9 h-9 rounded-lg bg-brand-600 flex items-center justify-center shrink-0">
          <Icon className="w-5 h-5 text-white" />
        </div>
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-300">
            Section {num}
          </div>
          <h2 className="text-lg font-bold leading-tight">{title}</h2>
        </div>
      </div>
      <div className="p-5 sm:p-6 space-y-4">
        {subtitle && <p className="text-sm text-slate-600 leading-relaxed">{subtitle}</p>}
        {children}
      </div>
    </section>
  );
}

function StepList({ steps }) {
  return (
    <ol className="space-y-2.5 text-sm text-slate-700">
      {steps.map((s, idx) => (
        <li key={idx} className="flex items-start gap-3">
          <span className="w-6 h-6 rounded-full bg-blue-50 text-brand-700 border border-blue-200 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
            {idx + 1}
          </span>
          <span className="leading-relaxed">{s}</span>
        </li>
      ))}
    </ol>
  );
}

function ScreenshotFrame({ src, caption, fallbackTitle }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-xs text-slate-500">
        {fallbackTitle}
      </div>
    );
  }
  return (
    <figure className="rounded-xl border border-slate-200 overflow-hidden bg-slate-100">
      <img
        src={src}
        alt={caption}
        onError={() => setFailed(true)}
        className="w-full h-auto block"
        loading="lazy"
      />
      <figcaption className="px-3 py-2 text-[11px] text-slate-600 bg-slate-50 border-t border-slate-200 font-medium">
        {caption}
      </figcaption>
    </figure>
  );
}

export default function UserGuidePage() {
  const { isAuthenticated, isSuperAdmin } = useAuth();
  const [support, setSupport] = useState({
    fixedBounceAmount: 600,
    supportPhone: '+91 98765 43210',
    supportEmail: 'support@fintrack.local',
    supportWhatsapp: '+91 98765 43210',
    supportHours: 'Mon-Sat, 9:30 AM - 6:30 PM IST',
    supportAddress: '123 Finance Tower, MG Road, Bengaluru',
    supportNote: 'For login issues, password resets, or subscription renewals, please contact our support team.',
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [openFaq, setOpenFaq] = useState(0);

  useEffect(() => {
    api
      .get('/help/support')
      .then((res) => {
        if (res.data?.data) setSupport(res.data.data);
      })
      .catch(() => {});
  }, []);

  const fixedAmt = Number(support.fixedBounceAmount ?? 600);
  const faqs = useMemo(() => buildFaqs(fixedAmt), [fixedAmt]);

  const filteredFaqs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return faqs;
    return faqs.filter((f) => f.q.toLowerCase().includes(q) || f.a.toLowerCase().includes(q));
  }, [faqs, searchQuery]);

  const whatsappHref = useMemo(() => {
    const digits = String(support.supportWhatsapp || '').replace(/\D/g, '');
    if (!digits) return null;
    const num = digits.length === 10 ? `91${digits}` : digits;
    return `https://wa.me/${num}?text=${encodeURIComponent('Hello FinTrack Support, I need help with my EMI Management account.')}`;
  }, [support.supportWhatsapp]);

  const handleDownloadPdf = () => {
    const base = import.meta.env.VITE_API_BASE_URL || '/api';
    window.open(`${base}/help/user-guide.pdf`, '_blank', 'noopener,noreferrer');
  };

  const backTarget = !isAuthenticated ? '/login' : isSuperAdmin ? '/super-admin' : '/';

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Standalone Header when viewed without business sidebar */}
      {!isAuthenticated || isSuperAdmin ? (
        <header className="bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-30 no-print">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-brand-600 flex items-center justify-center">
                <Wallet className="w-5 h-5 text-white" />
              </div>
              <div>
                <div className="font-bold text-sm leading-tight">FinTrack EMI User Manual</div>
                <div className="text-[11px] text-blue-200">Help Center &amp; Documentation</div>
              </div>
            </div>
            <Link
              to={backTarget}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-white/10 hover:bg-white/20 text-white transition"
            >
              <ArrowLeft className="w-4 h-4" />
              {!isAuthenticated ? 'Back to Login' : 'Back to Super Admin'}
            </Link>
          </div>
        </header>
      ) : null}

      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Hero Banner */}
        <div className="rounded-2xl bg-gradient-to-br from-slate-900 via-blue-950 to-brand-700 text-white p-6 sm:p-8 shadow-lg">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 text-blue-100 text-xs font-semibold">
                <BookOpen className="w-3.5 h-3.5" /> Complete Beginner-Friendly Guide
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                FinTrack EMI Management System — User Manual
              </h1>
              <p className="text-sm text-blue-100/90 leading-relaxed">
                Step-by-step instructions written in simple English for business owners, staff members,
                and administrators. Covers login, customers, guarantors, EMI payments, fixed{' '}
                <strong>{formatCurrency(fixedAmt)}</strong> bounce charges, documents, reports, and
                account security.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 no-print shrink-0">
              <button
                onClick={handleDownloadPdf}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-slate-900 hover:bg-blue-50 text-sm font-bold shadow-sm transition"
              >
                <Download className="w-4 h-4 text-rose-600" /> Download PDF Guide
              </button>
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/20 text-sm font-semibold transition"
              >
                <Printer className="w-4 h-4" /> Print Manual
              </button>
            </div>
          </div>

          {/* Search bar */}
          <div className="mt-5 max-w-md relative no-print">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search FAQs & topics (e.g. bounce, PDF, login)..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl text-sm text-slate-900 bg-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-300"
            />
          </div>
        </div>

        {/* Mobile Quick Jump Strip */}
        <div className="lg:hidden flex gap-2 overflow-x-auto pb-1 no-print">
          {TOC_ITEMS.map(({ id, label }) => (
            <a
              key={id}
              href={`#${id}`}
              className="px-3 py-1.5 rounded-full bg-white border border-slate-200 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-blue-50 hover:text-brand-700"
            >
              {label}
            </a>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Sticky Desktop Table of Contents */}
          <aside className="hidden lg:block lg:col-span-3 sticky top-20 no-print">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500 px-2 pb-2 border-b border-slate-100">
                Table of Contents
              </div>
              <nav className="mt-2 space-y-0.5">
                {TOC_ITEMS.map(({ id, label, icon: Icon }) => (
                  <a
                    key={id}
                    href={`#${id}`}
                    className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-blue-50 hover:text-brand-700 transition"
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{label}</span>
                  </a>
                ))}
              </nav>
            </div>
          </aside>

          {/* Main Documentation Content */}
          <div className="lg:col-span-9 space-y-6">
            {/* 1. Login Guide */}
            <SectionCard
              id="login"
              num="1"
              title="User Login Guide"
              icon={LogIn}
              subtitle="Learn how to open the website, sign in securely with your business credentials, and handle forgotten or expired accounts."
            >
              <StepList
                steps={[
                  'Open the FinTrack EMI website link given to you by your administrator using any modern browser on desktop or mobile.',
                  'On the Business Login page (/login), enter your Username / Login ID (for example: business001) or your registered Email Address.',
                  'Type your Password. You can tap the Eye icon to double-check what you typed before clicking sign in.',
                  'Click "Sign In to Business Workspace" to enter your private EMI dashboard.',
                  'To log out safely, click the Menu icon (☰) at the top-left corner, scroll down inside the left drawer, and click "Logout".',
                  'Forgot your password? Passwords are encrypted and cannot be viewed directly. Contact your Business Admin or Platform Support (Section 12) for a password reset.',
                  'Account inactive, blocked, or expired? The login screen will show the exact reason. Your data stays completely safe—contact the Super Admin to reactivate or extend your subscription.',
                ]}
              />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                <ScreenshotFrame
                  src="/docs/login-screen.png"
                  caption="Actual Business Login Screen (/login) — enter your Username or Email and Password"
                  fallbackTitle="Business Login Screen (/login)"
                />
                <ScreenshotFrame
                  src="/docs/super-admin-login.png"
                  caption="Actual Super Admin Login Screen (/super-admin/login) — Platform Owner Console"
                  fallbackTitle="Super Admin Login Screen (/super-admin/login)"
                />
              </div>
            </SectionCard>

            {/* 2. Dashboard Guide */}
            <SectionCard
              id="dashboard"
              num="2"
              title="Dashboard Guide"
              icon={LayoutDashboard}
              subtitle="Right after logging in, the Dashboard shows live numbers calculated directly from your database."
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                {[
                  ['Total Customers', 'Total number of customers added under your business account.'],
                  ['Total EMI Collection', 'Sum of all regular EMI payments collected so far (bounce payments are kept separate).'],
                  ['Total EMI Due', 'Total unpaid balance across all upcoming, partial, and overdue EMI installments.'],
                  ['Total Bounce Amount', 'Total bounce charges created and the unpaid portion still waiting to be collected.'],
                  ['Total Outstanding Amount', 'Combined total due = Total EMI Due + Total Unpaid Bounce Amount.'],
                  ['Recent & Monthly Collections', 'Visual charts showing Monthly EMI Collection, Paid vs Pending EMI, Monthly Bounce Report, and Monthly Revenue Statistics.'],
                ].map(([t, d]) => (
                  <div key={t} className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                    <div className="font-bold text-slate-900">{t}</div>
                    <p className="text-xs text-slate-600 mt-1">{d}</p>
                  </div>
                ))}
              </div>
            </SectionCard>

            {/* 3. Customer Management */}
            <SectionCard
              id="customers"
              num="3"
              title="Customer Management"
              icon={Users}
              subtitle="Add customers with manual unique Loan IDs, optional guarantor details, EMI configuration, and encrypted verification documents."
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="font-bold text-slate-900 uppercase tracking-wide mb-1">Section A: Loan &amp; Customer</div>
                  <p className="text-slate-600">Loan ID (manual entry, e.g. <code>LN-2026-001</code>), Customer Name, Phone Number, Device Name, Customer IMEI Number, Alternate Phone, Address, Notes.</p>
                </div>
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5">
                  <div className="font-bold text-indigo-900 uppercase tracking-wide mb-1">Section B: Guarantor (Optional)</div>
                  <p className="text-slate-600">Guarantor Name, Phone Number, Relationship (dropdown + Other), Device Name, Guarantor IMEI Number. Kept separate from customer details.</p>
                </div>
                <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3.5">
                  <div className="font-bold text-blue-900 uppercase tracking-wide mb-1">Section C: EMI &amp; Documents</div>
                  <p className="text-slate-600">Device Price, Down Payment, Remaining Amount (auto), Duration (Months), Monthly EMI Amount, Start Date, Due Day (1–31), and Document Uploads.</p>
                </div>
              </div>
              <StepList
                steps={[
                  'Open Menu (☰) → "Add Customer" (or click "Add Customer" on the Customer List page).',
                  'Enter a unique manual Loan ID (the system checks duplicates automatically while you type).',
                  'Fill in Customer Name, Phone Number, Device Name, and Customer IMEI Number (duplicate IMEIs are blocked inside your business account).',
                  'Optionally add Guarantor Information in Section B. Guarantor details stay hidden from the main list and appear clearly inside Customer Details.',
                  'Enter Device Price and Down Payment—Remaining Amount calculates automatically. Set Duration (Months), Monthly EMI Amount, Start Date, and monthly Due Day.',
                  'Optionally upload documents right now (or later from Customer Details → Documents tab), then click "Save Customer & Loan".',
                  'Search the Customer List by Loan ID, Name, Phone, Guarantor Name/Phone, or IMEI. Use View (Eye), Edit (Pencil), or Delete (Trash) icons on any row.',
                ]}
              />
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600">
                <strong>Customer List Columns (16):</strong> Loan ID • Customer Name • Phone Number • IMEI Number • Device Name • Down Payment • Remaining Amount • Monthly EMI Amount • EMI Start Date • EMI Duration • EMI Due Date • <strong>Total EMI Due Amount</strong> • <strong>Total EMI Bounce Amount</strong> • <strong>Total Outstanding Amount</strong> • Payment Status • Actions.
              </div>
            </SectionCard>

            {/* 4. EMI Management */}
            <SectionCard
              id="emi"
              num="4"
              title="EMI Management"
              icon={CalendarClock}
              subtitle="Track every monthly installment schedule with automatic Paid, Partial, Pending, and Overdue status updates."
            >
              <StepList
                steps={[
                  'New EMI accounts are automatically created whenever you save a new customer. To add another device loan for an existing customer, open Customer Details and click "Add Device EMI".',
                  'Each installment repeats on your chosen Due Day every month (automatically adjusted for shorter months like February).',
                  'Go to Menu (☰) → "EMI Management" to view all monthly schedules, filter by Month or Status (Paid / Partial / Pending / Overdue).',
                  'Open any customer → "EMI Details" tab to see installment-wise EMI Amount, Paid, EMI Due, Bounce Due, and Total Due.',
                  'At the top of Customer Details, check the 3 financial summary cards: Total EMI Due, Total Bounce Due (excludes paid & waived), and Grand Total Outstanding.',
                ]}
              />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-center">
                  <div className="text-[11px] font-bold uppercase text-amber-700">Total EMI Due</div>
                  <div className="text-sm text-amber-900 mt-1 font-semibold">Unpaid + Partial EMI Balances</div>
                </div>
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 text-center">
                  <div className="text-[11px] font-bold uppercase text-rose-700">Total Bounce Due</div>
                  <div className="text-sm text-rose-900 mt-1 font-semibold">Unpaid Bounces Only</div>
                </div>
                <div className="rounded-xl bg-slate-900 text-white p-3.5 text-center">
                  <div className="text-[11px] font-bold uppercase text-slate-300">Grand Total Outstanding</div>
                  <div className="text-sm text-emerald-300 mt-1 font-semibold">EMI Due + Bounce Due</div>
                </div>
              </div>
            </SectionCard>

            {/* 5. EMI Payment Management */}
            <SectionCard
              id="payments"
              num="5"
              title="EMI Payment Management"
              icon={CreditCard}
              subtitle="Collect full or partial EMI payments cleanly and print or download customer statements anytime."
            >
              <StepList
                steps={[
                  'Open "EMI Management" or Customer Details → "EMI Details" tab, and click "Pay" on the desired installment.',
                  'Enter the Payment Amount. For a partial payment, type any smaller amount received—the remaining balance stays open automatically and status changes to "Partial" (or stays "Overdue" if past due).',
                  'Pick the Payment Date, Payment Method (UPI, Cash, Bank Transfer, Card, Cheque, or Other), and optional Transaction Reference ID.',
                  'Click "Record Payment". All totals update automatically across Dashboard, Customer List, and Customer Details.',
                  'View past transactions inside Menu (☰) → "EMI Payments" or Customer Details → "Payment History" tab. Regular EMI payments and Bounce recovery payments are always listed separately.',
                  'To download or print a customer statement / receipt, open Customer Details and click "PDF", "Excel", or "Print" at the top right.',
                ]}
              />
            </SectionCard>

            {/* 6. Fixed Bounce Management */}
            <SectionCard
              id="bounces"
              num="6"
              title={`Fixed Bounce Management (${formatCurrency(fixedAmt)})`}
              icon={AlertOctagon}
              subtitle={`Simple, transparent policy: exactly ${formatCurrency(fixedAmt)} per eligible bounced EMI installment—no recurring increases.`}
            >
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-4 text-sm text-rose-900 space-y-1">
                <div className="font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-rose-700" />
                  Key Rule: Fixed {formatCurrency(fixedAmt)} Per Bounced Installment
                </div>
                <p className="text-xs text-rose-800">
                  The bounce charge does <strong>NOT</strong> grow every 15 days. If 1 installment bounces,
                  the bounce charge is <strong>{formatCurrency(fixedAmt)}</strong>. If 2 separate monthly
                  installments bounce, each gets its own charge (total{' '}
                  <strong>{formatCurrency(fixedAmt * 2)}</strong>). Paid or waived bounce charges are
                  excluded from Total Bounce Due.
                </p>
              </div>
              <StepList
                steps={[
                  `When an unpaid or partially paid EMI passes its due date, one fixed ${formatCurrency(fixedAmt)} bounce charge is created automatically.`,
                  'Installments paid in full before becoming overdue receive ₹0 bounce charge.',
                  'The system prevents duplicate bounce charges for the same installment even after server restarts or repeated scheduled checks.',
                  'Open Menu (☰) → "EMI Bounce Management" to view all bounce records, repeat bounce customers, and bounce payment history.',
                  'To collect a bounce payment, click the Card icon on a Pending row, enter amount/date/method/reference, and click "Record Bounce Payment".',
                  'Admins can also Waive (sets unpaid balance to ₹0 while keeping history) or Reverse an unpaid charge with an audit note.',
                ]}
              />
            </SectionCard>

            {/* 7. Customer Documents */}
            <SectionCard
              id="documents"
              num="7"
              title="Customer Documents"
              icon={FolderLock}
              subtitle="Store all verification files encrypted with AES-256-GCM inside private tenant-only storage."
            >
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs font-semibold text-slate-800">
                {['PAN Card', 'Aadhaar Card (Front & Back)', 'Customer Photo', 'Guarantor Photo', 'Cheque', 'Signed Agreement'].map((doc) => (
                  <div key={doc} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 flex items-center gap-2">
                    <FolderLock className="w-4 h-4 text-brand-600 shrink-0" />
                    <span>{doc}</span>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-1">
                <div className="rounded-xl border border-slate-200 p-3 flex items-start gap-2.5">
                  <Camera className="w-4 h-4 text-brand-600 shrink-0 mt-0.5" />
                  <div><strong>Camera Button:</strong> Take a live photo with mobile/laptop camera (supports front &amp; rear camera + retake).</div>
                </div>
                <div className="rounded-xl border border-slate-200 p-3 flex items-start gap-2.5">
                  <ImageIcon className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div><strong>Gallery Button:</strong> Pick existing JPG, JPEG, or PNG images from your device.</div>
                </div>
                <div className="rounded-xl border border-slate-200 p-3 flex items-start gap-2.5">
                  <FileText className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div><strong>PDF Button:</strong> Upload PDF documents directly, preview them, or download later.</div>
                </div>
              </div>
              <p className="text-xs text-slate-600">
                You can upload documents while adding a new customer or anytime later inside Customer Details → <strong>Documents</strong> tab. Every uploaded card lets you <strong>View</strong>, <strong>Download</strong>, <strong>Replace</strong>, or <strong>Delete</strong> securely.
              </p>
            </SectionCard>

            {/* 8. Reports and Records */}
            <SectionCard
              id="reports"
              num="8"
              title="Reports & Records"
              icon={FileBarChart2}
              subtitle="Download all 7 live reports in PDF or Excel (.xlsx) format directly from Menu (☰) → Reports."
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {[
                  ['All Customers', 'Loan ID, phone, device, IMEI, guarantor, and EMI terms.'],
                  ['Monthly EMI Collection', 'Regular EMI collections for the selected month (excludes bounce).'],
                  ['Pending EMI', 'Upcoming and partially paid installments with balance due.'],
                  ['Overdue EMI', 'Past-due unpaid installments with days overdue.'],
                  ['Bounce Report', 'Bounce charges, penalties, pending balance, and reasons.'],
                  ['Customer Outstanding Balance', 'Consolidated EMI Due + Bounce Due per customer.'],
                  ['Device Sales Report', 'Financed device prices, down payments, and sale dates.'],
                ].map(([name, desc]) => (
                  <div key={name} className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                    <div className="font-bold text-slate-900">{name}</div>
                    <div className="text-slate-600 mt-0.5">{desc}</div>
                  </div>
                ))}
              </div>
              <p className="text-xs text-slate-600">
                Click <strong>View</strong> to preview a report on screen, <strong>PDF</strong> for a formatted printable report, or <strong>Excel</strong> for spreadsheet analysis. Phone numbers and IMEIs are exported strictly as text so leading digits are never altered.
              </p>
            </SectionCard>

            {/* 9. Super Admin & Business Accounts */}
            <SectionCard
              id="multitenant"
              num="9"
              title="Super Admin & Business Accounts"
              icon={ShieldCheck}
              subtitle="Complete multi-tenant isolation keeps every business account strictly private and independent."
            >
              <StepList
                steps={[
                  'The Super Admin logs in at /super-admin/login and creates new Business Accounts under "Business Account Management".',
                  'Each business receives a unique Business ID (e.g. BIZ-0001), Tenant ID, Username / Login ID, Password, Start Date, and Expiry Date.',
                  'All business owners sign in at the same link (/login), yet each account sees ONLY its own customers, EMIs, payments, bounces, documents, and reports.',
                  'Cross-tenant access is strictly blocked at the backend API and PostgreSQL database level—business users can never view another business’s data or enter the Super Admin panel.',
                  `The Super Admin configures the platform Fixed Bounce Charge (currently ${formatCurrency(fixedAmt)}) and Help & Support contact details under "Platform Settings".`,
                  'When a subscription expires or is deactivated/blocked, access pauses gracefully without deleting any customer data. Reactivating restores everything instantly.',
                ]}
              />
            </SectionCard>

            {/* 10. FAQ Section */}
            <SectionCard
              id="faq"
              num="10"
              title="Frequently Asked Questions (FAQ)"
              icon={HelpCircle}
              subtitle={searchQuery ? `Showing ${filteredFaqs.length} matching FAQ(s) for "${searchQuery}"` : 'Click any question to expand the answer.'}
            >
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                {filteredFaqs.length === 0 ? (
                  <div className="p-6 text-center text-sm text-slate-500">No FAQs match your search.</div>
                ) : (
                  filteredFaqs.map((item, idx) => {
                    const isOpen = openFaq === idx || Boolean(searchQuery.trim());
                    return (
                      <div key={item.q} className="bg-white">
                        <button
                          type="button"
                          onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                          className="w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-slate-50 transition"
                        >
                          <span className="text-sm font-semibold text-slate-900">{item.q}</span>
                          {isOpen ? (
                            <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                          )}
                        </button>
                        {isOpen && (
                          <div className="px-4 pb-4 text-sm text-slate-600 leading-relaxed bg-slate-50/60">
                            {item.a}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </SectionCard>

            {/* 11. Security Guidelines */}
            <SectionCard
              id="security"
              num="11"
              title="Important Security Guidelines"
              icon={Lock}
              subtitle="Follow these simple habits to protect your business and customer privacy."
            >
              <ul className="space-y-2 text-sm text-slate-700">
                {[
                  'Never share your login username or password with unauthorized people.',
                  'Always click "Logout" after using the website on a shared computer or phone.',
                  'Keep customer PAN, Aadhaar, cheque, photo, and agreement files strictly confidential.',
                  'Always double-check payment amount, method, and transaction reference before submitting.',
                  'Contact your administrator or Platform Support immediately if you notice incorrect data or suspicious activity.',
                ].map((tip) => (
                  <li key={tip} className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{tip}</span>
                  </li>
                ))}
              </ul>
            </SectionCard>

            {/* 12. Help & Support (Configurable by Super Admin) */}
            <SectionCard
              id="support"
              num="12"
              title="Help & Support"
              icon={Phone}
              subtitle={support.supportNote || 'Contact our team anytime for login help, password resets, or subscription renewals.'}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex items-start gap-3">
                  <Phone className="w-5 h-5 text-brand-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-[11px] font-bold uppercase text-slate-400">Support Phone</div>
                    {support.supportPhone ? (
                      <a href={`tel:${support.supportPhone}`} className="font-semibold text-slate-900 hover:text-brand-600">
                        {support.supportPhone}
                      </a>
                    ) : (
                      <span className="text-slate-500">Not configured</span>
                    )}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex items-start gap-3">
                  <Mail className="w-5 h-5 text-brand-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-[11px] font-bold uppercase text-slate-400">Support Email</div>
                    {support.supportEmail ? (
                      <a href={`mailto:${support.supportEmail}`} className="font-semibold text-slate-900 hover:text-brand-600 break-all">
                        {support.supportEmail}
                      </a>
                    ) : (
                      <span className="text-slate-500">Not configured</span>
                    )}
                  </div>
                </div>
                <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-4 flex items-start gap-3">
                  <MessageCircle className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-[11px] font-bold uppercase text-emerald-700">WhatsApp Support</div>
                    {whatsappHref ? (
                      <a
                        href={whatsappHref}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold text-emerald-800 hover:underline"
                      >
                        {support.supportWhatsapp} (Chat on WhatsApp)
                      </a>
                    ) : (
                      <span className="text-slate-500">Not configured</span>
                    )}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex items-start gap-3">
                  <Clock className="w-5 h-5 text-brand-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-[11px] font-bold uppercase text-slate-400">Working Hours</div>
                    <div className="font-semibold text-slate-900">{support.supportHours || 'Not configured'}</div>
                  </div>
                </div>
                <div className="sm:col-span-2 rounded-xl bg-slate-50 border border-slate-200 p-4 flex items-start gap-3">
                  <MapPin className="w-5 h-5 text-brand-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-[11px] font-bold uppercase text-slate-400">Office Address</div>
                    <div className="font-medium text-slate-800">{support.supportAddress || 'Not configured'}</div>
                  </div>
                </div>
              </div>
            </SectionCard>
          </div>
        </div>
      </div>
    </div>
  );
}
