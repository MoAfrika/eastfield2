# Eastfield database backup and restore

The Supabase dashboard currently shows **no backups**, so do not treat database recovery as configured. Until a managed backup plan is enabled, the owner must arrange an encrypted daily database export and keep copies outside Vercel and GitHub.

## Daily export

Run from a trusted machine with PostgreSQL client tools installed. Set `DATABASE_URL` only in the shell's private environment or a secrets manager; never paste it into a ticket, chat, source file, or Git repository.

```sh
umask 077
pg_dump --format=custom --no-owner --no-privileges "$DATABASE_URL" --file "eastfield-$(date -u +%Y%m%d).dump"
pg_restore --list "eastfield-$(date -u +%Y%m%d).dump" >/dev/null
```

Copy the validated dump to encrypted storage with restricted access and retention. The application stores wash photos in Postgres, so the full database dump includes those photo records as well. Do not use a Vercel build artifact as the backup.

## Restore drill

Restore to a separate, empty recovery database first. Set its `DATABASE_URL` in a private shell, then run:

```sh
pg_restore --clean --if-exists --no-owner --no-privileges --dbname "$DATABASE_URL" "eastfield-YYYYMMDD.dump"
```

Run the Eastfield health check and verify the service catalogue, account access, booking history, payment/refund records, privacy requests, and photo records before switching production traffic. Never test a restore against the live database.

## Migration discipline

Keep the SQL migrations in `database/migrations/` versioned with the application. Back up before production schema changes. The API does not run migrations automatically; run `npm run db:migrate` against the intended database using a secure server-side connection string, then verify the migration status and key application flows before deploying that environment.

For a managed recovery point and point-in-time restore, review the current Supabase plan and enable the appropriate backup option before accepting high-value production traffic. A backup file is only useful after a restore has been tested.
