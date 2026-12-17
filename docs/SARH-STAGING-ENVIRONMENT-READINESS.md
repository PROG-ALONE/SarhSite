# SARH Staging Environment Readiness

Date: 2026-12-17
Repository: `PROG-ALONE/SarhSite`
Branch: `feature/sarh-auth-admin-i18n`
HEAD: `412e4ed6b8313309e87d15f5fba2c4ca40da0fca`

## 1. Read-only repository audit

### Git status
- Branch: `feature/sarh-auth-admin-i18n`
- HEAD: `412e4ed6b8313309e87d15f5fba2c4ca40da0fca`
- Working tree contains uncommitted changes:
  - `account-licensing.js`
  - `account.html`
  - `account.js`
  - `i18n/ar.json`
  - `i18n/en.json`
  - `docs/staging-validation-plan.md`
- No reset, checkout, commit, push, merge, or deploy was performed.

### Supabase configuration in the repository
- `supabase-config.js` is the browser configuration source.
- It currently sets:
  - `supabaseUrl`: `https://skdnerwznbdvmzxofngv.supabase.co`
  - `supabaseAnonKey`: present (publishable/anon key only; value not printed)
  - `checkoutEnabled`: `false`
- `account.html` loads `supabase-config.js` before `store-backend.js`.
- `store-backend.js` reads `window.SARH_CONFIG` and creates the browser Supabase client only when `isConfigured()` is true.
- No `.env` or `.env.example` files were found in the repository.
- No Vite environment-variable handling was found.
- No Vercel configuration files were found in the repository.
- Supabase Edge Functions read environment variables at runtime (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SARH_SITE_URL`). These are not browser configuration and were not changed.

### Current hosted project
- Hosted project ref: `skdnerwznbdvmzxofngv`
- This is the current production/hosted SARH project.
- It must not be used for staging validation.

### Places where the hosted project is configured
1. `supabase-config.js`: `supabaseUrl` and `supabaseAnonKey`.
2. `docs/PHONE-AUTH-SUPABASE-SETUP.md`: documents hosted project ref and read-only hosted settings.
No other repository file references the hosted project ref.

### Auth redirect and callback handling
- Google OAuth uses `window.location.href` as `redirectTo`.
- The account page allows only `return=index.html`.
- No separate OAuth callback route was found in the repository.
- Redirect allowlist behavior is implemented in `account.js`.

### Database and RLS context
- Migrations exist under `supabase/migrations`.
- No migration or database change was run during this readiness work.
- RLS and grants were not modified.
- RLS safety cannot be inferred from UI success.

## 2. Staging availability

### Finding
No independently provisioned and authorized Supabase staging project for SARH was found in the repository or available context.

A project named `khizana-staging` may exist in the Supabase organization, but its purpose, ref, configuration, and authorization for SARH account validation were not verified. It must not be treated as SARH staging.

### Required manual provisioning information
If a staging project is created, provide only these non-secret details:
- New staging project ref.
- New staging Supabase URL.
- Confirmation that the project is dedicated to SARH staging.
- Authorized test account arrangements.
- Approved email provider configuration for staging.
- Approved Google OAuth test provider configuration, if Google login is to be tested.
- Approved SMS provider and authorized test phone number, only if phone OTP is to be tested.

Do not provide or store service-role keys, passwords, OTPs, access tokens, or refresh tokens in this report.

## 3. Isolation design

### Proposed configuration model
Use a separate local-only staging configuration file that is never committed.

- Production file: `supabase-config.js` keeps the current hosted project values.
- Staging override: a local-only file, for example `supabase-config.staging.js`, with staging values only.
- The staging override must not be committed.
- Preview builds must not inherit production credentials by default.
- Production builds must keep their existing configuration.
- Staging must use synthetic test data only.
- The browser bundle must contain only the publishable/anon key.
- No service-role key may be exposed in the browser.

### Fail-closed checks to add before staging tests
These are planned checks, not implemented yet:
1. Refuse to run authentication tests if the configured Supabase URL equals the production URL.
2. Refuse to run authentication tests if the configured project ref equals `skdnerwznbdvmzxofngv`.
3. Require an explicit `STAGING_VALIDATION=true` flag before any OTP, OAuth, or session test.
4. Require a documented test account list before creating or using test users.
5. Stop immediately if any production host or project ref is detected.
6. Keep staging configuration outside committed source files.

### Isolation status
Isolation is designed but not yet implemented or proven. Therefore the current state is not ready for real authentication validation.

## 4. Staging validation plan

### Test 1 — Email OTP delivery and verification
- Preconditions: staging project configured; staging email test account available; email provider enabled in staging.
- Safe steps: open `account.html` with staging config; request an email code; verify a valid code; verify an invalid code; resend the code; reload the page.
- Expected result: valid code creates a session; invalid code fails; UI shows loading, success, and error states correctly.
- Evidence: console output, network statuses, screenshots or notes; no OTP value recorded.
- Result criteria: PASS if all steps succeed; BLOCKED if email provider or test account is unavailable; FAIL if a valid code is rejected or secrets appear.

### Test 2 — Google OAuth interactive login and callback
- Preconditions: Google OAuth configured in staging; authorized Google test account available.
- Safe steps: click “Continue with Google”; complete login; return to `account.html`; reload; sign out.
- Expected result: OAuth session is created and restored; sign-out invalidates it.
- Evidence: redirect URL, session state, console output, network statuses.
- Result criteria: PASS if login, callback, restore, and sign-out succeed; BLOCKED if Google settings must change; FAIL if tokens are exposed or callback is wrong.

### Test 3 — SMS OTP
- Preconditions: phone provider already enabled in staging; authorized test phone number available.
- Safe steps: select phone login; request SMS code; verify valid code; verify invalid code; reload.
- Expected result: SMS OTP succeeds and phone user accesses only their own data.
- Result criteria: PASS only if the provider is already enabled and an authorized number is used; BLOCKED if provider is disabled or no authorized number exists; FAIL if SMS succeeds without verification or cross-user access occurs.

### Test 4 — Session restoration after reload
- Preconditions: successful staging login.
- Safe steps: reload `account.html`; inspect dashboard load; use a separate browser profile.
- Expected result: same profile keeps the session; separate profile does not reuse it.
- Result criteria: PASS if restore works per profile; FAIL if another profile reuses the session or account data appears before session verification.

### Test 5 — Sign-out and session invalidation
- Preconditions: successful staging login.
- Safe steps: sign out; reload; attempt protected RPC calls with the old session.
- Expected result: dashboard hides, login form shows, session is invalid.
- Result criteria: PASS if local state clears and server session is invalid; FAIL if protected calls still succeed.

### Test 6 — RLS isolation between two synthetic test accounts
- Preconditions: two authorized synthetic staging users; read-only checks only.
- Safe steps: log in as user A; record their account ID; log in as user B in a separate profile; attempt read or update of user A’s profile, orders, or licenses; repeat applicable RPC calls.
- Expected result: no rows or authorization error for user B.
- Result criteria: PASS only with direct negative evidence; BLOCKED if safe accounts or environment are unavailable; FAIL if cross-user data is readable or mutable.

### Test 7 — Invalid and expired OTP handling
- Preconditions: staging email or phone OTP flow available.
- Safe steps: submit wrong code; wait for expiry if possible; resend code.
- Expected result: clear error; no false success before server response.
- Result criteria: PASS if errors are correct; FAIL if invalid code succeeds.

### Test 8 — Redirect allowlist and malformed `returnTo`
- Preconditions: staging or local static page.
- Safe steps: open `account.html?return=...` with allowed and disallowed values.
- Expected result: only `index.html` is accepted; all other values are ignored.
- Result criteria: PASS if disallowed values cannot redirect; FAIL if any other redirect occurs.

### Test 9 — Arabic and English UI after authentication
- Preconditions: staging login available.
- Safe steps: switch language; inspect auth and dashboard text; verify RTL/LTR.
- Expected result: no missing keys; correct direction.
- Result criteria: PASS if all visible text is translated and direction is correct; FAIL if keys or wrong direction appear.

### Test 10 — Runtime i18n completeness in authenticated dashboard
- Preconditions: staging login available.
- Safe steps: load dashboard in both languages; inspect console and visible UI.
- Expected result: no missing translation warnings and complete labels.
- Result criteria: PASS if complete; FAIL if missing keys or fallback keys appear.

## 5. Authorization requirements

Before real validation:
- Explicit owner approval for staging-only testing.
- Explicit approval for any test user creation.
- Explicit approval for any SMS or email delivery.
- Explicit approval for Google OAuth test account use.
- Agreement to delete test users and test data after validation.

## 6. Risks and unresolved blockers

1. No staging project ref exists or has been verified.
2. Preview builds may inherit production configuration unless fail-closed checks are implemented.
3. Phone OTP depends on provider setup that is not enabled in the hosted project and has not been verified in staging.
4. RLS has not been proven.
5. Real Supabase auth has not been tested.

## 7. Files inspected

- `supabase-config.js`
- `store-backend.js`
- `account.js`
- `account.html`
- `account-licensing.js`
- `docs/staging-validation-plan.md`
- `docs/PHONE-AUTH-SUPABASE-SETUP.md`
- `package.json`
- `supabase/config.toml`
- Supabase migration file list
- Git status and HEAD

## 8. Implemented fail-closed checks

Local guard files:
- `scripts/staging-guard.js`
- `scripts/check-staging.js`
- 
- `npm run staging:check`

Rules enforced:
- `STAGING_VALIDATION` must be exactly `true`.
- The configured Supabase URL or project ref must not match `skdnerwznbdvmzxofngv`.
- The integration test `supabase/tests/auth-sdk.integration.test.ts` refuses to run without the flag or against the production project ref.

Production configuration in `supabase-config.js` was not changed.

## Final decision

**BLOCKED — STAGING PROJECT REQUIRED**
