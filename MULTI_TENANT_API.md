# Multi-Tenant EMI Management System — API & Architecture Guide

## Roles & Portals

| Role | Login Portal (UI) | API Login Endpoint | Scope |
|---|---|---|---|
| **Super Admin** (`super_admin`) | `/super-admin/login` | `POST /api/super-admin/login` | Manages business accounts (`tenants`), subscriptions, resets, platform analytics, Super Admin audit logs. **Blocked (`403`)** from business tenant data endpoints. |
| **Business Admin / Staff** (`admin` / `staff`) | `/login` | `POST /api/auth/login` | Strictly scoped to authenticated user's `tenant_id`. **Blocked (`403`)** from `/api/super-admin/*`. |

## Default Credentials (Seeded)

- **Super Admin:** `superadmin` (or `superadmin@fintrack.local`) / `SuperAdmin@123456`
- **Migrated Default Business Account (`BIZ-0001`):** `business001` (or `admin@emimanager.local`) / `Admin@123456` (contains all pre-existing customer & EMI records)

> [!IMPORTANT]
> Change default passwords immediately before production deployment.

## Authentication & Session Security

- Access token (`JWT`, `type: "access"`, expires in `2h` by default) carries `sub`, `role`, `tenantId`, and `tv` (`tokenVersion`).
- Refresh token (`JWT`, `type: "refresh"`, signed with derived refresh secret, expires in `7d`) rotates access tokens via `POST /api/auth/refresh`.
- Every protected request re-validates `user.tokenVersion`, `user.isActive`, `tenant.accountStatus`, and `tenant.expiryDate >= today` against PostgreSQL.
- Deactivating, blocking, archiving, or resetting a tenant's password increments `token_version`, revoking all active sessions immediately.
- **`tenant_id` is NEVER accepted from request bodies, query strings, or URL params.**

## Super Admin Endpoints (`/api/super-admin`)

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/super-admin/login` | Super Admin sign-in |
| `GET` | `/api/super-admin/dashboard` | Platform KPIs (total/active/inactive/expired/customers/EMI collected/outstanding/bounce due) + expiring soon |
| `GET` | `/api/super-admin/tenants` | Search, filter (`Active`/`Inactive`/`Blocked`/`Expired`/`Archived`), paginate business accounts |
| `POST` | `/api/super-admin/tenants` | Create business account + primary admin user atomically (`bcrypt`) |
| `GET` | `/api/super-admin/tenants/:id` | Business account details & aggregated stats |
| `PUT` | `/api/super-admin/tenants/:id` | Edit business details, dates, username, status |
| `POST` | `/api/super-admin/tenants/:id/status` | Activate / Deactivate / Block / Archive (`token_version++` on restriction) |
| `POST` | `/api/super-admin/tenants/:id/reset-password` | Reset password (`bcrypt`) & revoke existing sessions |
| `DELETE` | `/api/super-admin/tenants/:id` | Archive by default (`?permanent=true` deletes tenant & encrypted document folder) |
| `GET` | `/api/super-admin/audit-logs` | Platform-level Super Admin audit logs |

## Auth Endpoints (`/api/auth`)

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/auth/login` | Business login with `identifier` (username or email) + `password` |
| `POST` | `/api/auth/refresh` | Exchange valid refresh token for fresh access + refresh token |
| `POST` | `/api/auth/logout` | Audit logout event |
| `GET` | `/api/auth/me` | Return authenticated user + linked tenant metadata |
| `POST` | `/api/auth/register` | Business Admin adds staff/admin inside **their own** tenant only |
| `GET` | `/api/auth/users` | List users inside **their own** tenant only |
| `POST` | `/api/auth/change-password` | Change own password & return rotated tokens |

## Tenant-Isolated Business Endpoints

All business routes enforce `authenticate` + `requireTenant` and scope every query/write by `req.tenantId`:

- `/api/customers` (+ `/api/customers/:customerId/documents`)
- `/api/devices` (tenant-scoped IMEI uniqueness)
- `/api/emi` (accounts, installments, payments, bounce config)
- `/api/bounces` (manual, auto-cron, waive, reverse, bounce payments)
- `/api/dashboard` (statistics, overdue-customers, monthly-collections)
- `/api/notifications` (due today, upcoming, overdue, pending bounces)
- `/api/reports` (JSON, PDF, Excel branded with the business account name)
- `/api/audit-logs` (tenant-scoped audit trail for business admins)

## Database & Storage Isolation

- Migration: `backend/prisma/migrations/0006_multi_tenant/migration.sql`
- PostgreSQL Row-Level Security (RLS) enabled with `tenant_isolation_policy` on `customers`, `devices`, `emi_accounts`, `emi_installments`, `emi_payments`, `emi_bounces`, `bounce_payments`, and `customer_documents`.
- Tenant-scoped unique constraints:
  - `customers`: `(tenant_id, customer_code)`, `(tenant_id, loan_id)`
  - `devices`: `(tenant_id, imei)`
  - `emi_accounts`: `(tenant_id, account_code)`
- Encrypted document storage path: `backend/private_uploads/customer_documents/<tenant_id>/<uuid>.enc` (AES-256-GCM).
