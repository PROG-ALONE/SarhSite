# Staging-Only Validation Plan — SARH Account Auth

## Safety rules
- Use a separate Supabase staging project only.
- Do not use the production URL in `supabase-config.js`.
- Do not create, update, or delete production users, sessions, or data.
- Use test accounts and disposable email/phone numbers.
- Revoke all test sessions after the run.

## Staging setup
1. Create a new Supabase project named `sarh-staging`.
2. Apply every migration in `supabase/migrations` in order.
3. Seed only test data required by the migrations.
4. Create a local-only config override for staging:
   - Copy `supabase-config.js` to a local file not committed.
   - Set `supabaseUrl` and `supabaseAnonKey` to the staging values.
5. Serve the site locally and confirm `window.SarhStore.isConfigured()` is true.

## Test accounts
- `staging-email@example.com` with a known password.
- A second email user for cross-user RLS checks.
- A test phone number in E.164 format.
- A Google test account allowed by the staging OAuth provider.

## Validation matrix

### Email OTP
1. Open `account.html` in staging config.
2. Enter the test email and request a code.
3. Confirm Supabase sends the email.
4. Enter the code and verify.
5. Confirm the dashboard loads and no secret appears in the browser.
6. Reload the page and confirm the session restores.
Expected: login succeeds, dashboard loads, reload keeps the session.

### SMS OTP
1. Select phone login.
2. Enter the test E.164 number.
3. Request and receive the SMS code.
4. Verify the code.
5. Confirm the dashboard loads.
Expected: SMS OTP succeeds and the phone user can access only their own data.

### Google OAuth
1. Click “Continue with Google”.
2. Complete OAuth in the staging provider.
3. Confirm the redirect returns to `account.html`.
4. Confirm the dashboard loads.
Expected: OAuth session is created and no token is exposed in page content.

### Session restore
1. Log in with one test account.
2. Reload `account.html`.
3. Confirm the account data loads without a new login.
4. Open a second browser profile and confirm it does not reuse the first session.
Expected: session restore works per browser profile.

### Sign-out
1. Click “Sign out”.
2. Confirm the dashboard hides and the login form shows.
3. Reload the page.
4. Confirm the user must log in again.
5. Confirm the revoked session cannot call protected RPCs.
Expected: local state clears and server session is invalid.

### RLS
1. Log in as user A.
2. Record user A’s account ID.
3. Log in as user B in a separate profile.
4. Attempt to read or update user A’s profile, orders, or licenses using the browser client.
5. Confirm Supabase returns no rows or an authorization error.
6. Repeat with direct RPC calls where applicable.
Expected: users cannot read or modify another user’s data.

## Evidence to collect
- Screenshots or short notes for each step.
- Browser console output.
- Network request status for Supabase calls.
- Any error messages returned by Supabase.

## Cleanup
1. Sign out all test users.
2. Delete test users and test data from staging.
3. Revoke OAuth test sessions.
4. Remove the local staging config override.

## Exit criteria
- All six matrix areas pass.
- No cross-user data access is possible.
- No production data or credentials are used.
- The staging project can be reset or deleted after validation.