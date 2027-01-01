# Production: 0078 to 0115

_1 January 2027. **Prepared and rehearsed on this computer only.** Every step that touches production needs the founder's written approval. Replaces part C of `RELEASE-INTEGRATED.md`._

36 migrations: 0078–0115 without 0093 and 0113 ([numbers](MIGRATION-NUMBERS.md)). 0113 is unused; 0093, 0029, 0030 and 0033 stay out.

## Before the evening
- [ ] The same commit passed on staging: migrations, walks, phones (B in `RELEASE-INTEGRATED.md`, with `apply dates` after `apply approval`).
- [ ] Settings 17–28 in `RELEASE-GATES.md`. On production `NEXT_PUBLIC_SITE_URL` is production's own address.
- [ ] The CTO ran `scripts/production-release.sh check` (reads only). **It has never been run: production's history may differ from our files.** If it stops, no release until the reason is known.
- [ ] The invoice query was run and every wrong invoice decided.
- [ ] Email templates, Site URL and redirect addresses of production's Supabase, as on staging (the app expects the new links).
- [ ] The centres know the time.

## The evening (CTO's computer: psql and pg_dump 17, Node 22, python3, openssl, Docker with `npx supabase start`)
1. **Close the site:** Vercel, project `linguabc-os`, Settings, General, Pause. People see an error page. Write down the live deployment first.
2. **Backup**, outside the repository, then verified on the second computer with the same SHA-256:
```bash
read -rs BACKUP_DB_URL; read -rs SUPABASE_SECRET_KEY; read -rs BACKUP_PASSPHRASE; export BACKUP_DB_URL SUPABASE_SECRET_KEY BACKUP_PASSPHRASE
```
```bash
scripts/full-backup.sh make production ~/jamy-backups
```
```bash
scripts/full-backup.sh verify ~/jamy-backups/production-TIME.enc
```
3. **The migrations.** It refuses without the approval, a fresh backup, the exact commit, or with the site open. It asks for the words PRODUCTION 0115.
```bash
read -rs PRODUCTION_DB_URL; export PRODUCTION_DB_URL SITE_CLOSED=yes RELEASE_COMMIT=… APPROVED='who, when' BACKUP_VERIFIED='who, when, sha256' BACKUP_AT=…
```
```bash
scripts/production-release.sh apply
```
4. The app of the same commit, as a production deployment. Pausing also switches off that a new deployment takes the address by itself: promote it, look at it after step 5 opens the site, and check that the setting is on again. Then the safety settings:
```bash
scripts/production-release.sh after
```
5. Resume in Vercel, without telling the centres yet. A person checks every role in a throwaway `qa-` centre, then the centres are told.
6. `unset` all the values. The passphrase is kept apart from the backup; without it the backup is lost.

## The way back
- **A migration fails:** it changed nothing; the ones before it stay. Keep the site closed. Fix it and run `apply` again, or go back.
- **Before anybody has worked with it:** the older deployment first, then `undo 0115` (`LOGINS_KEPT=yes` when student logins exist, see `STUDENT-LOGINS.md`), `undo 0114`, `undo 0112` and so on, newest first. Rehearsed to 0077: schema, people and money exactly as before.
- **After a centre has worked with it:** fix forward. A restore would lose payments and attendance.
- **A full restore of the hosted project** (database, files, Vault) was not rehearsed: the backup is proved by restoring it into a local database. Before the evening, the CTO tries it once into a new, empty Supabase project.

## What the scripts were tested for
- `rehearse_production_release.sh`: every refusal (wrong address, commit, approval, backup, open site, a 0113 file, changed or unknown history, 0033 in the history, student logins in use), a stop in the middle and going on, changed money noticed, all the way back, forward again.
- `full-backup.sh` on a full local Supabase: database, files, Vault and jobs; wrong passphrase, a damaged file, a cut-off file, the other project's address and a folder in the repository are refused.
- **Not tested:** the real connection to staging or production, a Mac, Windows. Use `make staging` for staging's backup first: that is the real trial.
