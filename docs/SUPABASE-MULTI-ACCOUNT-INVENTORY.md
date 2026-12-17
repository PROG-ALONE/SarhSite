# Supabase Multi-Account Inventory

Date: 2026-12-17
Repository: `PROG-ALONE/SarhSite`
Branch: `feature/sarh-auth-admin-i18n`
HEAD: `412e4ed6b8313309e87d15f5fba2c4ca40da0fca`

## Access scope

The Supabase CLI is authenticated as `haidernassef4@gmail.com`. It can access one organization and two projects. The other two requested accounts/organizations were not accessible during this read-only audit. Those items are marked BLOCKED/NOT TESTED, not assumed absent.

## Accessible organization

- Organization name: `Sarh`
- Organization ID: `ipcdfalqrlsyjjejwfsx`
- Account: `haidernassef4@gmail.com`
- Authentication method: email/password CLI login

## Accessible projects

### 1. rukba-v2

- Project ref: `ldfnrizwmnqepvmcwqmm`
- Organization ID: `ipcdfalqrlsyjjejwfsx`
- Region: Northeast Asia (Tokyo)
- Created: 2026-12-17 09:13:42 UTC
- Edge Functions: none
- Secrets: none
- Storage buckets: `rukba-private`
- Migrations:
  - `202612170001` schema
  - `202612170002` rls
  - `202612170003` storage
  - `202612170004` gym_fields
  - `202612170005` plan_fields
- Public tables and estimated rows:
  - audit_log 548
  - consults 3
  - daily_logs 25
  - exercise_logs 188
  - goals 7
  - gym_clearance 0
  - gym_sessions 0
  - gym_sets 0
  - gym_stages 6
  - gym_templates 5
  - levels 6
  - phase_exercises 24
  - phases 3
  - profile_history 17
  - profiles 1
  - report_notes 1
  - timeline_events 21
  - user_settings 1
  - xrays 2
- RLS: own-row policies for authenticated users on all listed public tables.
- Auth providers and redirect URLs: not readable through the CLI queries used.
- GitHub integration: not verified.
- Backups: not verified.

### 2. khizana-sarh

- Project ref: `mvwvozsxgofppjjdcavt`
- Organization ID: `ipcdfalqrlsyjjejwfsx`
- Region: Northeast Asia (Tokyo)
- Created: 2026-12-11 18:27:19 UTC
- Edge Functions: none
- Secrets: `SUPABASE_DB_URL` (digest recorded, value not recorded)
- Storage buckets: none detected
- Migrations:
  - `0005` khizana_entitlement_rls
  - `0008` harden_default_privileges
  - `0009` harden_auth_triggers
- Public tables and estimated rows:
  - auth_trigger_errors 0
  - khizana_states 1
  - licenses 0
  - profiles 1
  - trial_records 1
- RLS policies:
  - khizana_states: own delete/insert/select/update for authenticated users
  - licenses: public SELECT for own licenses
  - profiles: public INSERT/SELECT/UPDATE for own profile
  - trial_records: public SELECT for own trial; service_role UPDATE
- Auth providers and redirect URLs: not readable through the CLI queries used.
- GitHub integration: not verified.
- Backups: not verified.

## Not accessible during this audit

### Organization B
- Organization ID: `eblqbprfagzqchtuzdal`
- Account: `sarh.1448.2026@gmail.com`
- Expected projects: Khizana, SARH
- Status: **BLOCKED** (not accessible with the current CLI login)

### GitHub-authenticated Supabase account
- Expected projects: Dhura, Mihwer
- Status: **BLOCKED** (not accessible with the current CLI login)

## Local application references found

- `supabase-config.js` points to `https://skdnerwznbdvmzxofngv.supabase.co`.
- The SARH hosted project ref is `skdnerwznbdvmzxofngv`.
- No Dhura or Mihwer Supabase reference was found in this repository.
- No Rukba application reference was found in this repository beyond the separate project audit.

## Safety result

No Supabase settings, memberships, billing, transfers, migrations, or data were changed during this inventory.
