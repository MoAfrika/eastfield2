# Eastfield Vercel release review — 5 November 2026

## Deploy this source

Use the existing MoAfrika/eastfield2 repository with Vercel Root Directory **Eastfield2**, framework **Vite**, Node **24.x**, install **npm ci**, build **npm run build**, output **dist**. When deploying this folder on its own, use the folder root instead of Eastfield2. Do not deploy dist alone: the server API must be deployed too.

The browser sends /api requests to the Vercel Function, which enforces permissions and accesses PostgreSQL through a server-only DATABASE_URL. Authentication uses this app's own sessions; it does not use Supabase Auth. Supabase can supply PostgreSQL without rewriting the login system. Use its transaction-pooler connection string for runtime and a direct/session connection for migrations. Do not put database passwords or email/payment keys in VITE_ variables or Git.

## Database activation

Use a dedicated Eastfield database, with separate preview and production databases. The available Supabase project named Mjolo App is unrelated and has not been modified.

On a new empty database, run `npm run db:migrate` with DATABASE_URL set securely. This creates the schema and seeds service defaults without demo users. For an existing database, back it up and reconcile its migration history before running this command. Never rerun the initial schema over customer data.

The new recovery migration enables RLS on application tables and revokes Supabase anon/authenticated table privileges if those roles exist. The server connection must be the table owner or a suitably privileged server-only role; clients access data exclusively through the authorised API. No permissive public RLS policies are added.

## Added security and usability

- Single-use, hashed password reset tokens, 20-minute expiry and revocation of all sessions after reset.
- Account and trusted-platform-IP throttling, asynchronous password derivation, strict request validation and streaming body size limits.
- Block status manipulation reopening cancelled/expired/no-show bookings; cap customers at five upcoming bookings; prevent staff redeeming their reward for a walk-in.
- Mobile typography, larger controls, flexible grids, modal scroll locking and safe-area handling. Homepage logo no longer overlaps the booking text on narrow phones.

## Required external configuration

- DATABASE_URL in the intended Vercel environment; migrations applied.
- APP_MODE=production, LIVE_PAYMENTS=false for initial pay-at-wash testing.
- RESEND_API_KEY, verified RESET_EMAIL_FROM and exact HTTPS APP_ORIGIN for password reset. Test real delivery before accepting customer accounts. Test harnesses mock email delivery and do not send messages.
- Verified owner account promoted manually to admin, confirmed prices/hours/contact details and backup/restore procedures.
- PayFast merchant credentials and sandbox passphrase, a successful sandbox checkout/ITN verification, duplicate-notification check, and a refund reconciliation walkthrough before live payments. Configure `PAYFAST_SANDBOX=true` and `LIVE_PAYMENTS=false` first. Live credentials and a business-approved live test payment remain owner actions. No live charges were made.

WhatsApp, SMS and background push remain unconnected. Ready alerts work while the app is open. Automated payment tests validate the application's handling of signed events, not an actual bank/provider transaction. Local browser emulation is not a physical-device Safari test. No source review can guarantee every security vulnerability has been eliminated.

## November customer operations additions

- Customer mobile number and separate WhatsApp service-update opt-in are stored. No outbound WhatsApp provider is configured, so no external messages are sent.
- Customer cancellation waitlist supports one active request per service/date; staff/admin can offer a 30-minute in-app slot alert. An offer is not a reservation and the customer must complete a booking.
- Account privacy requests are submitted in-app and handled by an admin review queue. Deletion requests are not automatically hard-deleted, preserving review and financial-record retention checks.
- Staff can view only their own provisional Wash Champion score. Admin standings remain on the competition portal.
- Reports include an admin-only daily closeout CSV; spreadsheet formula input is escaped.
- PWA install prompt is available where the browser supports it. Web push is not active until VAPID keys and an outbound push sender are configured.
- `database/migrations/20261106130000_customer_operations.sql` must be applied to every environment before these routes are used. The Eastfield Supabase project has this schema applied and RLS is enabled on the new tables.
- Supabase currently has no backup configured. Follow `BACKUP_RESTORE.md`; complete and verify a restore drill before relying on production data recovery.
