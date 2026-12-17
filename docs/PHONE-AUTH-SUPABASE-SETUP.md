# SARH phone OTP — Supabase setup and test record

Date: 2026-12-17. Project: SARH (`sarhsite`), hosted Supabase project `skdnerwznbdvmzxofngv`.
No hosted Supabase setting was changed. No SMS was sent. No production data was changed.

## 1. Current verified state (read-only)

Hosted public Auth settings (`GET https://skdnerwznbdvmzxofngv.supabase.co/auth/v1/settings`, 2026-12-17):

- `external.phone = false` → **Phone provider is disabled** on the hosted project.
- `sms_provider = "twilio"` → Twilio is the selected SMS provider preset; credentials are not verifiable from the public endpoint.
- `phone_autoconfirm = false` → OTP verification is required (keep this).
- `disable_signup = false`, `external.email = true`.

Repository state:

- `supabase-config.js` points the browser to the hosted project with the publishable key only.
- `store-backend.js` already implements the phone OTP calls:
  - `requestOtp(identity, username, "phone")` → `auth.signInWithOtp({ phone, options: { shouldCreateUser: true, data: { username } } })`.
  - `verifyOtp(code)` after a phone request → `auth.verifyOtp({ phone, token, type: "sms" })`.
  - Phone format check: `^\+[1-9]\d{7,14}$`.
- `account.html` country picker writes E.164 values (`+<dial><local>`), including `+964` and the other listed countries.
- `account.html` verification input accepts 6–8 digits; keep the OTP length at 6.
- `supabase/functions/sarh-licensing/handler.ts` accepts a user with `phone_confirmed_at`, so phone-authenticated users are treated as verified.
- `supabase/config.toml` has no `[auth.sms]` block today; local phone OTP is not configured.

## 2. Exact hosted setup required (needs owner approval)

Dashboard: `https://supabase.com/dashboard/project/skdnerwznbdvmzxofngv/auth/providers` → **Phone**.

### Phone provider

1. Enable **Phone provider**.
2. Keep phone autoconfirm off (`phone_autoconfirm = false`) so users must verify the OTP.
3. Keep SMS signup enabled so new users can register by phone (`shouldCreateUser: true` is sent by the site).
4. Set these values explicitly:
   - OTP length: `6` (allowed 6–10; site accepts 6–8).
   - OTP expiry: `300` seconds recommended (Supabase default is 60 seconds). A longer expiry covers delayed SMS delivery.
   - Minimum time between OTP requests for the same number: `60` seconds (hosted default).
   - SMS template: keep the default (`Your code is {{ .Code }}`) first. An Arabic template can be added later; it must contain the OTP placeholder.
5. If using **Twilio Verify** instead of Twilio Messaging: Supabase's OTP expiry, length, and template fields do not control Verify. Configure those in Twilio Verify. Twilio Verify also returns the same token until it succeeds or expires.

### SMS provider: Twilio (recommended; already the selected preset)

Create or use a paid Twilio account that can send SMS to the target countries, including Iraq `+964`; trial accounts only send to verified numbers and need a sender number.

Enter in Supabase **Authentication → Sign In / Providers → Phone**:

| Supabase field | Twilio source | Example format |
| --- | --- | --- |
| Twilio Account SID | Twilio Console → Account Info → Account SID | `AC...` |
| Twilio Auth Token | Twilio Console → Account Info → Auth Token | secret |
| Twilio Message Service SID | Twilio Console → Messaging → Services → Messaging Service SID; the service must contain an SMS-capable sender number | `MG...` |

Twilio Messaging requires a message service with a purchased/verified sender number. Confirm SMS delivery and sender rules for every launch country (`+964` first).

### Alternative: Twilio Verify

Select **Twilio Verify** as the SMS provider and enter:

| Supabase field | Twilio source |
| --- | --- |
| Twilio Account SID | `AC...` |
| Twilio Auth Token | secret |
| Twilio Verify Service SID / Service ID | Twilio Verify → Services → `VA...` |

Twilio Verify creates the OTP itself. Supabase's SMS template/expiry/length settings are ignored; set them in Twilio Verify.

### Other supported providers

MessageBird (`originator`, `access_key`), Vonage (`from`, `api_key`, `api_secret`), and TextLocal (`sender`, `api_key`; community-supported) are supported by Supabase Auth. They need their own sender/account setup and are not configured in this project.

### Custom SMS hook (only if a regional gateway is required)

Supabase Auth supports **Auth Hooks → Send SMS Hook**, which replaces the built-in providers and calls an Edge Function (for example, a regional SMS gateway or WhatsApp). This is **not implemented** in this repo. It needs a new Edge Function, a hook secret, deployment, and approval. Note: a current Supabase Dashboard issue can still require format-valid placeholder Twilio credentials when enabling Phone provider with the hook enabled; use placeholders only if the hook is truly enabled.

### Limits and abuse protection

- Auth → Rate Limits: default `sms_sent` is 30 messages per hour per project; sign-in/sign-up and OTP verification limit is 30 per 5 minutes per IP. Keep these low enough for the SMS budget.
- Supabase recommends CAPTCHA for SMS endpoints. Enabling CAPTCHA on the hosted project would break current OTP requests until the site sends `options.captchaToken`; this frontend work is **not done**. Do not enable CAPTCHA before adding it.

### Secrets rule

- Put the Twilio Auth Token only in the Supabase Dashboard (hosted) or local environment/secret storage.
- Do not commit it to `supabase-config.js`, `config.toml`, or docs.
- The browser needs only the Supabase URL and publishable key, which are already in `supabase-config.js`.

## 3. Safe tests without production changes

### A. Already run — PASS

1. **Read-only hosted settings check** (`GET /auth/v1/settings`): recorded above. No writes.
2. **Mock phone OTP contract test** (Node VM + fake Supabase SDK, no network): PASS.
   - `requestOtp("+9667701234567", "Phone User", "phone")` sends `{ phone, options: { shouldCreateUser: true, data: { username } } }`.
   - `verifyOtp("123456")` sends `{ phone, token: "123456", type: "sms" }` and saves the profile.
   - `requestOtp("07701234567", ..., "phone")` is rejected as invalid without a run; local number must be E.164.
3. **Existing unit test** `node --test supabase/tests/store-auth-concurrency.test.mjs`: 4/4 PASS.
4. **Headless browser UI test** (done in the previous change): picker, Arabic/English search, shared `+966` dial across login/register, email guard, language change without duplicate listeners — PASS. This test did not call Supabase.

### B. Local Supabase instance — exact safe run (NOT RUN; blocked)

Use a local stack only. It creates local users in the local database only; no hosted data is touched.

1. Required tools: Supabase CLI (`supabase` 3.6.0 is installed), Deno (installed), Docker daemon (currently **not running**).
2. Add a temporary local block to `sarhsite/supabase/config.toml` (revert after testing; never commit test OTP numbers; never run `supabase config push` with test numbers):

```toml
[auth.sms]
enable_signup = true
template = "رمز الدخول إلى صَرح: {{ .Code }}"
max_frequency = "5s"
otp_length = 6
otp_expiry = 300

[auth.sms.twilio]
enabled = true
account_sid = "placeholder"
message_service_sid = "placeholder"
auth_token = "placeholder"

[auth.sms.test_otp]
"9647700000000" = "123456"
```

Placeholder Twilio values work for local test numbers; no SMS is sent. Test numbers must be in international format without `+` in `config.toml`.

3. Start the local stack: `cd sarhsite && supabase start` (requires Docker running).
4. Run the existing local integration test (it skips the phone test unless both phone env vars are set):

```sh
cd sarhsite
SUPABASE_URL=http://127.0.0.1:54321 \
SUPABASE_PUBLISHABLE_KEY=<local publishable key from `supabase status`> \
SUPABASE_ANON_KEY=<local anon key from `supabase status`> \
SUPABASE_MAILPIT_URL=http://127.0.0.1:54324 \
SUPABASE_FUNCTIONS_URL=http://127.0.0.1:54321/functions/v1 \
SUPABASE_TEST_PHONE=+9647700000000 \
SUPABASE_SMS_TEST_OTP=123456 \
deno test --allow-net --allow-env --allow-read supabase/tests/auth-sdk.integration.test.ts
```

`auth-sdk.integration.test.ts` checks phone OTP signup/verification, session creation, isolated profile RLS, and sign-out. Omit `SUPABASE_FUNCTIONS_URL` if Edge Functions are not served locally. `supabase db reset` is local-only if migrations need applying.

5. Optional full browser test against local Supabase: temporarily point `supabase-config.js` at the local URL/key (do not commit), open `account.html`, choose a country, enter test number `9647700000000` with `+964` (or configure the number accordingly), request OTP, verify with `123456`. Revert the config after the test.

### C. Hosted test phone numbers — do not use without approval

Supabase Dashboard can store `<number>=<OTP>` test numbers with a required **Test OTPs Valid Until** date. It still requires enabling Phone provider and an SMS provider (placeholder credentials work for test numbers), so it changes hosted Auth configuration. Anyone with the test number and code can sign in; remove test numbers before launch or set expiry. **Do not run `supabase config push` from a config with `test_otp`** — Supabase docs state it copies test numbers to the hosted project with a 10-year expiry.

### D. Real SMS test — blocked

Requires enabled hosted Phone provider, real Twilio (or other) credentials, an SMS-capable sender number, an owned test phone (e.g. `+964...`), and approval for possible SMS cost. Do not send real SMS until those exist.

## 4. Blocked / NOT TESTED

| Item | Status | Reason |
| --- | --- | --- |
| Enable Phone provider on hosted `skdnerwznbdvmzxofngv` | **BLOCKED** | Public settings show `external.phone=false`; changing Auth settings needs Dashboard/Management API access and owner approval. |
| Twilio account credentials + sender number / Messaging or Verify service | **BLOCKED** | No Twilio account credentials or service SIDs provided. Secrets must go in Supabase Dashboard/local env, not the repo. |
| Iraq `+964` and multi-country SMS delivery | **BLOCKED** | Twilio sender/route and local regulations must be verified with a real provider; unverified. |
| Real SMS send and verify | **NOT TESTED / BLOCKED** | Needs provider enabled, credentials, owned test phone, and spend approval. |
| Hosted test phone numbers | **BLOCKED (unsafe on production)** | Changes hosted Auth settings and allows fixed-code login; needs explicit approval and expiry/removal. |
| Local Supabase phone integration test | **NOT TESTED / BLOCKED** | Docker daemon is not running (`docker info` fails); local `config.toml` has no `[auth.sms]` test block; local stack not started. Tools `supabase` and `deno` are installed. |
| CAPTCHA protection | **BLOCKED / follow-up** | Not configured; client OTP calls do not send `captchaToken`; enabling now would break OTP. Needs frontend work and approval. |
| Send SMS Hook with regional provider | **NOT IMPLEMENTED** | Needs new Edge Function, hook secret, deploy, and approval. |
| Hosted rate limits and private provider credentials | **NOT VERIFIED** | Not exposed by the public settings endpoint; requires Dashboard/Management API access. |

No code change was needed for the basic phone OTP path. The only prepared artifact is this setup and test record.
