# SARH Staging and Integration Validation Report

Date: 2026-12-17
Repository: `PROG-ALONE/SarhSite`
Branch: `feature/sarh-auth-admin-i18n`
HEAD: `412e4ed6b8313309e87d15f5fba2c4ca40da0fca`

## 1. Environment inventory

- Hosted Supabase project ref: `skdnerwznbdvmzxofngv`
- Hosted Supabase URL: `https://skdnerwznbdvmzxofngv.supabase.co`
- Browser configuration file: `supabase-config.js`
- Configuration source: static `window.SARH_CONFIG`
- Environment variable system: none in the frontend; no `.env` or Vercel config files in the repository
- Edge Functions use Supabase-injected runtime variables: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SARH_SITE_URL`

## 2. Staging availability

Result: **BLOCKED — STAGING PROJECT REQUIRED**

No independent SARH staging Supabase project was found or verified. A project named `khizana-staging` may exist in the organization, but it was not verified as a SARH staging project and must not be used without authorization.

Production project `skdnerwznbdvmzxofngv` was not used for authentication tests.

## 3. Implemented fail-closed checks

Files:
- `scripts/staging-guard.js`
- `scripts/check-staging.js`
- 
- `npm run staging:check`

Rules:
- `STAGING_VALIDATION` must equal `true`.
- The configured URL or project ref must not equal production project `skdnerwznbdvmzxofngv`.
- `supabase/tests/auth-sdk.integration.test.ts` refuses to run without the flag or against the production project ref.

Verified behavior:
- Missing flag: fails.
- Production URL with flag: fails.
- Non-production URL with flag: passes.

Production configuration in `supabase-config.js` was not changed.

## 4. Authentication validation status

| Test | Environment | Evidence | Result |
|---|---|---|---|
| Email OTP | Staging | Not run; no staging project | BLOCKED |
| Google OAuth | Staging | Not run; no staging project | BLOCKED |
| SMS OTP | Staging | Hosted project has phone disabled; no staging provider verified | BLOCKED |
| Session restore | Staging | Not run | BLOCKED |
| Sign-out | Staging | Not run | BLOCKED |
| Invalid/expired OTP | Staging | Not run | BLOCKED |
| Redirect allowlist | Local code review | `account.js` allows only `index.html` | PASS (code review only) |
| Arabic/English after auth | Local i18n check | 356 keys, 0 missing | PASS (local only) |

Mock/local tests are labeled MOCK and do not prove real Supabase behavior.

## 5. Database and RLS status

- Migrations exist under `supabase/migrations`.
- No migration was run during this work.
- No production database write was performed.
- RLS safety was not tested.
- RLS result: **BLOCKED**

## 6. Wayl integration review

Repository evidence:
- Wayl functions exist under `supabase/functions`.
- Tests exist: `supabase/tests/wayl-contract.test.ts`, `wayl-link.test.ts`, `wayl-order-validation.test.sql`.
- Frontend uses publishable/anon configuration only.

Not verified:
- Live sandbox payment flow.
- Webhook signature verification in a live environment.
- Idempotency under live duplicate events.
- Purchase/license mapping in a live environment.

Wayl result: **NOT TESTED**

## 7. Manual provisioning requirements

To unblock staging:
1. Create a dedicated Supabase project for SARH staging.
2. Apply all migrations in order to that project only.
3. Seed synthetic test data only.
4. Create a local-only staging config override.
5. Configure email provider and test account.
6. Configure Google OAuth test provider if Google login will be tested.
7. Enable phone provider only if an authorized test number and provider are available.
8. Set `STAGING_VALIDATION=true` and a non-production URL before running auth tests.

Required non-secret inputs:
- Staging project ref.
- Staging Supabase URL.
- Authorized test account arrangement.
- Approved email/Google test provider configuration.
- Approved SMS provider and test number, if phone testing is requested.

## 7.1 Close-remaining-blockers update

Guard verification with synthetic configuration only:
- Missing flag: BLOCKED.
- Missing URL and project ref: BLOCKED.
- Malformed URL: BLOCKED.
- Production project ref: BLOCKED.
- Synthetic non-production URL with flag: PASS.

No request was sent to Production. No real authentication or payment test was run.

Staging status remains BLOCKED because no separate SARH staging project was verified.

## 8. Status

Workstream B status: **BLOCKED**

The staging guard is implemented, but real authentication, RLS, and Wayl integration tests cannot run until a separate authorized staging project exists.
