# EMI Management System — REST API Documentation (PostgreSQL + Prisma)

Base URL: `http://localhost:5000/api`

Protected routes require:
```http
Authorization: Bearer <jwt_token>
```

---

## Health
- `GET /health` — Verifies API & PostgreSQL connectivity.

## Authentication (`/api/auth`)
- `POST /auth/login` — Authenticates user and returns `{ token, user }`.
- `POST /auth/register` — Creates first admin if DB has no users; otherwise admin-only.
- `POST /auth/logout` — Logs audit event and acknowledges logout.
- `GET /auth/me` — Returns current user.
- `GET /auth/users` — *(Admin only)* Lists users.
- `POST /auth/change-password` — Changes authenticated user's password.

## Customers (`/api/customers`)
- `GET /customers` — Query: `search`, `status` (`Paid` | `Partial` | `Pending` | `Overdue`), `company`, `hasBounce`, `fromDate`, `toDate`, `sortBy`, `sortDir`, `page`, `limit`.
- `POST /customers` — Creates customer (`customer_code` auto-generated), device (strict unique `imei`), EMI account, and auto-generated monthly installments inside `prisma.$transaction`.
- `GET /customers/:id` — Complete customer profile, devices, EMI accounts, installments, EMI payments, bounces, and bounce payments.
- `PUT /customers/:id` — Updates customer & primary device.
- `DELETE /customers/:id` — Deletes customer (cascades cleanly) with audit log.

## Devices (`/api/devices`)
- `GET /devices`, `GET /devices/check-imei`, `POST /devices`, `PUT /devices/:id`, `DELETE /devices/:id`

## EMI (`/api/emi`)
- `GET /emi` (alias `GET /emi/installments`) — Paginated installments + summary totals.
- `POST /emi` — Creates a new device + EMI account with auto-generated monthly installments.
- `GET /emi/:id` — Single EMI account details with schedule & payment history.
- `POST /emi/:id/installments` — Adds a manual installment entry.
- `POST /emi/:id/payments` — Records full/partial/FIFO payment inside `prisma.$transaction` + writes `audit_logs`.
- `GET /emi/accounts` — All EMI accounts with remaining balance & next due date.
- `GET /emi/payments` — Complete regular EMI payment history.
- `DELETE /emi/payments/:paymentId` — Reverses a payment inside a transaction and recalculates balances.

## EMI Bounces (`/api/bounces`)
- `GET /bounces`, `POST /bounces`, `GET /bounces/:id`, `PUT /bounces/:id`, `DELETE /bounces/:id`
- `POST /bounces/:id/payments` — Records separate bounce recovery payment.
- `GET /bounces/repeat-customers` — Customers with 2+ bounces.
- `GET /bounces/payments` — Complete bounce payment history.

## Dashboard (`/api/dashboard`)
- `GET /dashboard/statistics` — 8 KPI summary cards (`totalCustomers`, `totalDevices`, `totalEmiAccounts`, `totalEmiCollected`, `totalPendingEmi`, `totalOverdueEmi`, `totalBounceAmount`, `totalPendingBounceAmount`).
- `GET /dashboard/monthly-collections` — Monthly EMI Collection, Monthly Bounce Report, Paid vs Pending EMI, Monthly Revenue Statistics, and Payment Method breakdown.

## Reports (`/api/reports/:reportType`)
Query: `format=json|pdf|xlsx`, optional `month=YYYY-MM`, `customerId` (for `customer-statement`).
- `customers` — All Customers
- `emi` — Pending EMI alias
- `monthly-collections` — Monthly EMI Collection
- `pending-emi` — Pending EMI
- `overdue-emi` — Overdue EMI
- `bounces` — Bounce Report
- `customer-outstanding` — Customer Outstanding Balance
- `device-sales` — Device Sales Report
- `customer-statement` — Customer-wise EMI Statement

## Utilities
- `GET /notifications` — Overdue, Due Today, Upcoming, and Unpaid Bounce alerts with WhatsApp reminder URLs.
- `GET /payment-methods` — Active payment methods from PostgreSQL.
- `GET /audit-logs` — *(Admin only)* Paginated audit trail from `audit_logs`.
