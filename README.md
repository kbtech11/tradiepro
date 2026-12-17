# TradiePro — Tradie Management Platform

Production-grade trades management software built with **Next.js (App Router)**, **TypeScript**, **PostgreSQL + Prisma**, **Tailwind CSS**, **TipTap**, **Sharp** (server-side EXIF/GPS stripping), **PDFKit**, and **Stripe**.

## Core Architectural Principles

- **Server-enforced RBAC & Object-Level Authorization**:
  - `ADMIN`: Full access across all modules, HR/payroll, accounts, marketing, integrations, settings, and audit log.
  - `STAFF` (Employees & Contractors): Strictly isolated to their own assigned jobs, bookings, leads/clients created by or assigned to them, timesheets, leave, documents, and payslips/payment advice. Server queries and API routes enforce object-level scope.
  - `CLIENT` (Client Portal): Isolated to their own quotes, agreements, jobs, client-visible photos, invoices, receipts, and messages.
- **Zero GPS / Location Tracking**:
  - No browser geolocation APIs (`Permissions-Policy: geolocation=()`).
  - Addresses are plain text only.
  - Every uploaded photo is processed server-side with `sharp` to strip all EXIF, GPS, IPTC, and XMP metadata before storage.
- **No Fake Seed Data**:
  - `npm run db:seed` seeds only the initial admin user (from env vars), role permissions, default company settings, default service types, sequence counters, default follow-up rules, and unconfigured integration placeholders.
- **Graceful Unconfigured Integrations**:
  - Missing Stripe, Email, SMS, Meta, or Google Ads credentials never crash the app; features report `"Not connected, configure in Admin > Integrations"`.
  - Secrets are encrypted at rest with **AES-256-GCM** (`ENCRYPTION_MASTER_KEY`) and masked in all API responses and UI views.

---

## Modules

1. **Dashboard (`/dashboard`)**
   - Admin KPIs (revenue received, outstanding/overdue invoices, jobs by status, new leads, bookings today/week, follow-ups due, active staff on jobs), leads by source, date range filter, and audit activity feed.
   - Staff KPIs (jobs today, upcoming bookings, follow-ups due, jobs missing required before/after photos, latest pay items).
2. **CRM & Booking Calendar (`/crm`, `/calendar`)**
   - Kanban & list lead pipeline (`NEW`, `CONTACTED`, `FOLLOW_UP`, `QUOTE_SENT`, `BOOKED`, `POSTPONED`, `WON`, `LOST`), call/note/activity timeline, CSV lead import, UTM / `gclid` / `fbclid` capture.
   - Booking flow: staff/admin availability validation (prevents double-booking and blocks approved leave), creates linked `Job` (`SCHEDULED`), reschedules with reason + history + old-slot release, cancels with reason + immediate slot release + linked job cancellation + lead status return.
3. **Job Management (`/jobs`, `/jobs/[id]`)**
   - Status flow (`SCHEDULED -> IN_PROGRESS -> COMPLETED -> INVOICED -> PAID`, plus `ON_HOLD`, `CANCELLED`) with full status history.
   - **Hard Completion Photo Gate**: server blocks transitioning a job to `COMPLETED` unless at least 1 `BEFORE` and 1 `AFTER` photo have been uploaded.
   - Internal vs client-visible notes, materials used, team messaging, and one-click invoice creation.
4. **HR & Payroll (`/hr` — Admin Only)**
   - Staff & contractor directory (invite via secure set-password link, deactivate/reactivate, pay basis: hourly/daily/fixed per job).
   - Staff documents with expiry tracking & automated admin alerts.
   - Staff allocation & conflict detection against overlapping bookings and approved leave.
   - Leave requests (approve/reject) and Timesheets (auto-built from job Start/Finish timestamps or manual entry with reason).
   - Pay runs: auto-calculated from approved timesheets or fixed job fees, bonuses/deductions/reimbursements, contractor invoice attachment, Payslip / Remittance Advice PDF generation, and CSV export.
5. **Tradie Worker Portal (`/worker`, `/worker/hr`, `/worker/hazards`, `/worker/profile`)**
   - Mobile-first installable PWA (`manifest.webmanifest` + `sw.js`).
   - My Day (assigned jobs, tap-to-call, text address with optional external Maps link without location permission), Start/Finish job actions, Before/After camera upload, field notes, hazard reporting with photo, personal CRM, leave requests, timesheets, payslips, and personal documents/profile.
6. **Agreements, Quotes & Document Management (`/documents`, `/quote/[token]`)**
   - Customizable company letterhead, TipTap rich-text template library with merge fields (`{{client.name}}`, `{{quote.total}}`, etc.) and version history, document library with signed download URLs, and quotes with public/portal e-signature (typed or drawn) + one-click conversion to job (and optional deposit invoice).
7. **Accounts (`/accounts` — Admin Only)**
   - Invoices (from job, quote, or scratch), configurable tax (`AUD` / `GST 10%` default), discounts, deposits, credit notes, recurring invoices, automated overdue reminders, server-side PDFs.
   - Stripe online card payments + webhook reconciliation, offline payments (cash, bank transfer, EFTPOS), partial payments, and refunds.
   - Expenses with receipt upload, manual-distance mileage claims, and P&L / aging / job profitability reports with CSV export.
8. **Client Portal (`/portal`, `/portal/login`)**
   - Magic email link or password sign-in.
   - View jobs, hours worked, client-visible before/after photos, request reschedule, two-way team message thread, review & e-sign quotes, view/download shared agreements, pay invoices online via Stripe, and download payment receipt PDFs.
9. **Marketing & Auto Follow-Up Engine (`/marketing` — Admin Only)**
   - **Auto Follow-Up Engine**: multi-step Email/SMS/Task rules with quiet hours, merge tags, automatic stop on Booked/Won/Lost/Reply/Unsubscribe/Paused, automatic `"Nurture"` tagging when sequences finish unbooked, and per-rule recovered leads/revenue reporting.
   - **Email Marketing**: CSV/XLSX bulk contact import with column mapping & duplicate merge, CSV export, contact lists, dynamic segments, suppression list, campaign builder, throttled queued sending, open/click/bounce/complaint/unsubscribe tracking, and compliance footer.
   - **Meta & Google Ads**: ad stats sync, CAPI / offline conversion event dispatch (`Lead`, `Schedule`, `Purchase`) with SHA-256 hashed identifiers, `event_id` deduplication, retry queue, and multi-channel attribution & ROI dashboard.
10. **Admin Settings & API Management (`/admin/integrations`, `/admin/settings`, `/admin/audit-log`)**
    - Encrypted credential management with connection testing & sync logs, scoped inbound website lead API keys + embed snippet, outbound webhooks, company/localization settings, service types, and audit log.

---

## Quick Start (Local Development)

### 1. Prerequisites
- Node.js 20+ (tested on Node 24)
- PostgreSQL 16+ (or Docker)

### 2. Configure Environment
Copy `.env.example` to `.env` and fill in your values:
```bash
cp .env.example .env
```
Key variables:
- `DATABASE_URL`: PostgreSQL connection string.
- `APP_URL`: Public URL of the app (e.g. `http://localhost:3000`).
- `ENCRYPTION_MASTER_KEY`: 32-byte hex key (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).
- `SESSION_SECRET`: Long random secret (32+ chars) for HMAC signed URLs and CSRF tokens.
- `CRON_SECRET`: Shared bearer secret for `/api/cron/run` and `/api/webhooks/email-events`.
- `STORAGE_DRIVER`: `local` (default, stores under `LOCAL_STORAGE_PATH`) or `s3` (configurable via Admin > Integrations).
- `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_NAME`, `SEED_COMPANY_NAME`: Initial admin account seeded by `npm run db:seed`.

### 3. Install, Migrate, Seed & Run
```bash
npm install
npx prisma generate
npx prisma migrate deploy
npm run db:seed
npm run dev
```

In a second terminal, run the background job & follow-up worker:
```bash
npm run worker
```
(Alternatively, invoke `POST /api/cron/run` with `Authorization: Bearer <CRON_SECRET>` on a schedule.)

---

## Docker Compose Deployment

1. Create `.env` with strong secrets (`ENCRYPTION_MASTER_KEY`, `SESSION_SECRET`, `CRON_SECRET`, `SEED_ADMIN_PASSWORD`).
2. Start PostgreSQL, Redis, the Next.js app, and the background worker:
```bash
docker compose up -d --build
```
3. Seed the initial admin user once:
```bash
docker compose exec app npm run db:seed
```
App runs on `http://localhost:3000`.

---

## Configuring Integrations (Admin > Integrations)

All external providers are optional and configured dynamically via **Admin > Integrations**:
- **Email (`EMAIL`)**: Supports SMTP/SES, Resend, or SendGrid. Powers staff invites, client portal magic links, notifications, invoices/quotes, follow-ups, and marketing campaigns.
- **SMS (`SMS`)**: Twilio (`accountSid`, `authToken`, `fromNumber`). Used for booking confirmations/reschedules/cancellations and SMS follow-up steps.
- **Stripe (`STRIPE`)**: `publishableKey`, `secretKey`, `webhookSecret`. Point Stripe webhook to `POST /api/webhooks/stripe` listening for `checkout.session.completed`.
- **Meta (`META`)**: App ID/Secret, System User Access Token, Pixel ID, Ad Account ID, Page ID, Webhook Verify Token. Lead Ads webhook URL: `/api/webhooks/meta-leads`.
- **Google Ads (`GOOGLE_ADS`)**: Developer Token, OAuth Client ID/Secret/Refresh Token, Customer ID, Conversion Action IDs, and Lead Form Webhook Key (`/api/webhooks/google-leads`).
- **Website Lead Capture (`ApiKey`)**: Generate scoped API keys in **Admin > Integrations** and POST leads to `POST /api/webhooks/website-lead` with header `x-api-key`.
- **Object Storage (`STORAGE`)**: Local disk by default, or any S3-compatible bucket (AWS S3, Cloudflare R2, MinIO).

---

## Verification Commands

```bash
npm run typecheck
npm run lint
npm test
npm run build
```
