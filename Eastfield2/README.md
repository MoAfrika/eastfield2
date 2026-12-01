> Release update: security fixes and mobile improvements are included. Read LAUNCH_REVIEW.md before deploying.

# Eastfield Car Wash — Vercel edition

Includes bookings, queue estimates, ready alerts, private wash photos, repeat bookings, referral vouchers, rotating theme-specific logos, and one free wash after ten completed, paid washes. Free rewards cover the selected service and SUV surcharge; extras remain chargeable. Free reward washes do not earn stamps.

## Local preview

1. Install Node.js 24.
2. Run `npm ci`, then `npm run dev`.
3. Open http://localhost:5173. This local demo uses PGlite and fictional records.

## Deploy to Vercel

1. Extract this ZIP, upload the source to your Git repository, and import it in Vercel. Alternatively deploy the extracted project using the Vercel CLI.
2. Use the Vite framework preset, Node.js 24.x, build command `npm run build`, output directory `dist`.
3. Create a **new, empty PostgreSQL database** using your chosen provider. Keep its connection URL server-side. This package does not provision a database or copy any existing Netlify data.
4. Add `DATABASE_URL` as a secret to the Vercel project. Use separate databases for preview and production. Configure `APP_MODE=production`, `LIVE_PAYMENTS=false`. Set `APP_ORIGIN` to the exact site origin (scheme and host), or omit it to validate against each request's origin.
5. In a trusted local terminal or migration job with DATABASE_URL set securely, run `npm run db:migrate` once before opening the application. The migration command creates the schema, records migration checksums and seeds the real service defaults with no demo users. It is idempotent and does not run automatically on a Vercel build.
6. Deploy. The included `vercel.json` routes `/api/*` to the PostgreSQL-backed Vercel Function and other paths to the React app.
7. Confirm business prices and hours, register the owner's account, and have a trusted database administrator assign only that verified account the admin role. All public signups remain customers. Password recovery is implemented; configure and verify email delivery before customer launch. See LAUNCH_REVIEW.md.
8. To connect PayFast, set the server-only Vercel variables `PAYFAST_MERCHANT_ID`, `PAYFAST_MERCHANT_KEY` and `PAYFAST_PASSPHRASE`. Keep `PAYFAST_SANDBOX=true` (the default) and `LIVE_PAYMENTS=false` while testing. Configure the PayFast ITN URL as `https://<your-domain>/api/webhook/payfast`. Confirm the hosted checkout, a successful sandbox ITN, duplicate ITN handling and the resulting booking/payment state before switching `PAYFAST_SANDBOX=false` and explicitly enabling `LIVE_PAYMENTS=true`. Never put PayFast credentials in client-side variables or commit them. PayFast refunds are initiated in the merchant dashboard and recorded in the app with the external refund reference. Yoco remains supported as a fallback when PayFast credentials are absent.

Vercel's free Hobby plan is for personal, non-commercial use. Use a suitable commercial plan for the live car-wash business. PostgreSQL has its own provider terms and usage limits.

## Existing Netlify data

Do not point the fresh-schema migration command at an existing application database without migrating its history first. Customer accounts, bookings, photos and loyalty balances require a separate controlled data migration if they already exist on Netlify. Existing customer data has not been exported or modified.

## Verification

Run `npm run build` and `npm test`. The suite covers authorisation, private photos, queue summaries, referral vouchers, payment/refund verification and the ten-wash free reward. Cloud database connections and external delivery/payment services require live-environment verification. See LAUNCH_REVIEW.md for the deployment settings and limits.

Ready notifications work in the open app. Optional desktop notifications require browser permission and an open app. WhatsApp, SMS and background push are not connected.
