# FinTrack EMI — Full-Stack EMI Management System (PostgreSQL + Prisma)

A complete, production-ready **EMI Management Web Application** built with **React.js (Vite + Tailwind CSS + Recharts)**, **Node.js / Express.js**, **PostgreSQL**, and **Prisma ORM**.

---

## Tech Stack

- **Frontend:** React 18, React Hooks, React Router DOM, Axios, Tailwind CSS, Recharts, Lucide Icons
- **Backend:** Node.js, Express.js, REST API, **PostgreSQL**, **Prisma ORM**, JWT Auth, `bcryptjs`, Zod Validation, `pdfkit` (PDF), `exceljs` (Excel)

---

## PostgreSQL Database Schema (10 Relational Tables)

Defined in [backend/prisma/schema.prisma](backend/prisma/schema.prisma) and migrated with PostgreSQL `CHECK` constraints in [backend/prisma/migrations/0001_init/migration.sql](backend/prisma/migrations/0001_init/migration.sql):

1. `users` — UUID PK, email unique, bcrypt password hashes, roles (`admin` / `staff`)
2. `customers` — UUID PK, auto-generated `customer_code` (`CUST-0001`), phone, `alternate_phone`, indexed on phone & name
3. `devices` — UUID PK, strict unique `imei` (`VARCHAR(32)`), indexed on `imei`, `device_price` `NUMERIC(12,2)`
4. `emi_accounts` — UUID PK, `account_code` (`EMI-0001`), `device_price`, `down_payment`, `remaining_amount`, `monthly_emi_amount`, `DATE` start_date, `duration_months`, `due_day`
5. `emi_installments` — UUID PK, auto-generated schedule, `emi_amount`, `paid_amount`, `DATE` due_date, `TIMESTAMPTZ` payment_date, status (`Paid` / `Partial` / `Pending` / `Overdue`)
6. `payment_methods` — UUID PK, normalized lookup (`Cash`, `UPI`, `Bank Transfer`, `Card`, `Cheque`, `Other`)
7. `emi_payments` — UUID PK, strictly regular EMI payments (`NUMERIC(12,2)`, `TIMESTAMPTZ` payment_date, `transaction_reference`)
8. `emi_bounces` — UUID PK, separate bounce records (`bounce_amount`, `penalty_amount`, `total_bounce_amount`, `paid_amount`, `waived_amount`, status `Pending` / `Paid` / `Waived`)
9. `bounce_payments` — UUID PK, strictly bounce recovery payments (never counted in regular EMI collections)
10. `audit_logs` — UUID PK, `JSONB` details, IP address, actor user ID, `TIMESTAMPTZ`

All financial columns use `NUMERIC(12,2)` (never `FLOAT`), phone/IMEI use `VARCHAR`, due dates use `DATE`, payment timestamps use `TIMESTAMPTZ`, and database `CHECK` constraints prevent invalid amounts.

---

## Setup & Installation

### 1. Prerequisites
- **Node.js** 18+ (tested on Node v24)
- **PostgreSQL** 14+

### 2. Install Dependencies
```bash
npm run install:all
```

### 3. Configure Environment Variables
```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```
Update `DATABASE_URL` in `backend\.env` with your PostgreSQL connection string and set a strong `JWT_SECRET`.

### 4. Generate Prisma Client, Migrate & Seed
```bash
npm run prisma:generate
npm run db:migrate
npm run db:seed
```
Seeded admin account:
- **Email:** `admin@emimanager.local`
- **Password:** `Admin@123456`

### 5. Run Development Servers
```bash
# Terminal 1 — API (http://localhost:5000)
npm run dev:backend

# Terminal 2 — UI (http://localhost:5173)
npm run dev:frontend
```

### 6. Run Tests & Production Build
```bash
npm run test:backend
npm run build
```

See [docs/API.md](docs/API.md) for full API documentation.
