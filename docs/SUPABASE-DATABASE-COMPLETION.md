# Supabase Database Completion

Date: 2026-12-17
Repository: `PROG-ALONE/SarhSite`

## Rukba (rukba-v2, `ldfnrizwmnqepvmcwqmm`)

Status: **PARTIAL / NEEDS REVIEW**

Verified:
- 5 migrations applied.
- 19 public tables.
- Own-row RLS policies for authenticated users.
- Storage bucket `rukba-private`.
- No Edge Functions.
- No secrets.

Not verified:
- Restore drill.
- Auth provider configuration.
- Cross-user isolation test.
- Backup evidence.

## Khizana (khizana-sarh, `mvwvozsxgofppjjdcavt`)

Status: **PARTIAL / NEEDS REVIEW**

Verified:
- 3 migrations applied.
- 5 public tables.
- RLS policies for own profile, licenses, trials, and Khizana state.
- One secret named `SUPABASE_DB_URL`.
- No storage buckets detected.
- No Edge Functions.

Not verified:
- Full schema against application expectations.
- Trial and entitlement integrity.
- Licensing and SARH link.
- Restore drill.
- Auth provider configuration.

## SARH (`skdnerwznbdvmzxofngv`)

Status: **BLOCKED**

Not accessible with the current CLI login. Repository evidence shows Supabase usage and migrations, but live schema, RLS, and data were not audited.

## Rakba application database

The Rukba project is the accessible Rakba database. It is in Organization A and already matches the target organization.

## Dhura

Status: **BLOCKED**

No accessible Dhura project was found. Schema, RLS, and migration status are unknown.

## Mihwer

Status: **BLOCKED**

No accessible Mihwer project was found. It must keep independent authentication and must not be forced to use SARH authentication.

## Safety result

No database changes, migrations, RLS changes, grants changes, or data writes were performed.
