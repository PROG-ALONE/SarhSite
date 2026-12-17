# Khizana Duplicate Supabase Audit

Date: 2026-12-17
Repository: `PROG-ALONE/SarhSite` (workspace) + `PROG-ALONE/khizana-sarh` (separate repo on disk)
Branch (SarhSite): `feature/sarh-auth-admin-i18n`
Mode: READ ONLY. No project transfer, creation, deletion, migration, Auth, RLS, grants, secrets, GitHub, or deployment change was made.

## 1. Scope and method

This audit inspects every Khizana-related Supabase project across the three accounts defined in the target allocation:

1. Organization `ipcdfalqrlsyjjejwfsx` — account `haidernassef4@gmail.com` (email/password CLI).
2. Organization `eblqbprfagzqchtuzdal` — account `sarh.1448.2026@gmail.com`.
3. GitHub-authenticated Supabase account — Dhura and Mihwer.

Evidence sources: Supabase CLI (authenticated as `haidernassef4@gmail.com`), linked-project files in `khizana-sarh` and `SarhSite`, Vercel project metadata, migration files, backup artifacts, and prior read-only reports. No secrets, keys, tokens, OTPs, or passwords are recorded.

## 2. Phase 1 — Read-only inventory

### 2.1 Account A — Organization `ipcdfalqrlsyjjejwfsx` (`haidernassef4@gmail.com`)

CLI access: PASS. Organization list returns exactly one organization: `Sarh` (`ipcdfalqrlsyjjejwfsx`).

Current projects returned by `supabase projects list`:

| Project name | Project Ref | Region | Created (UTC) | Status |
|---|---|---|---|---|
| rukba-v2 | `ldfnrizwmnqepvmcwqmm` | Northeast Asia (Tokyo) | 2026-12-17 09:13:42 | ACTIVE_HEALTHY |
| khizana-sarh | `mvwvozsxgofppjjdcavt` | Northeast Asia (Tokyo) | 2026-12-11 18:27:19 | ACTIVE_HEALTHY |

#### Project A1 — `khizana-sarh` (`mvwvozsxgofppjjdcavt`) — Khizana Production

- Exact project name: `khizana-sarh`
- Exact project ref: `mvwvozsxgofppjjdcavt`
- Organization ID: `ipcdfalqrlsyjjejwfsx`
- Account identity / login method: `haidernassef4@gmail.com` (email/password CLI; keychain session)
- Region: Northeast Asia (Tokyo) (`ap-northeast-1`)
- Status: ACTIVE_HEALTHY
- Creation date: 2026-12-11 18:27:19 UTC
- GitHub repository / branch: repository `PROG-ALONE/khizana-sarh`, branch `dev/phase6` (HEAD `c50a4c548565d6b9868688c703d70e085d967cb0` per deploy review). Supabase GitHub integration on the project itself: NOT VERIFIED.
- Application URLs / deployments:
  - `https://khizana.vercel.app` (Vercel project `khizana`, older, has env vars)
  - `https://khizana-sarh.vercel.app` (Vercel project `khizana-sarh`, newer, no env vars)
  - Vercel env (Production/Preview/Development) all point to prod ref `mvwvozsxgofppjjdcavt` (per production backup report; values not recorded)
- Database migration history (remote CLI tracking): `0005`, `0008`, `0009` applied; `0001`–`0004`, `0006`, `0007`, `0010`, `0011` applied manually / not tracked by CLI (per production backup report).
- Tables and row counts (verified 2026-12-17):
  - `profiles`: 1
  - `trial_records`: 1
  - `khizana_states`: 1
  - `licenses`: 0
  - `auth_trigger_errors`: 0
- Auth users count: 1 (personal data not exposed)
- RLS policies: 10 policies across 4 tables (khizana_states 4 entitled/own; licenses public SELECT own; profiles public INSERT/SELECT/UPDATE own; trial_records public SELECT own + service_role UPDATE)
- Storage buckets: none detected
- Edge Functions: none
- Secrets (names only): `SUPABASE_DB_URL` (digest recorded, value not recorded)
- Latest verified backup / restore evidence:
  - Encrypted logical backup at `~/KhizanaBackups/prod/20261215T081300Z/` (`khizana-prod-20261215T081300Z.tar.gz.gpg`, AES-256, chmod 600), key at `~/.config/khizana/prod-backup.key` (chmod 600, outside Git)
  - SHA256 verified: decrypt exit 0, plain hash = decrypted hash, 21 files checked, all JSON parse, counts match catalog
  - Restore drill: NOT performed on production (only staging precedent ~10.2s, 40/40). PITR not available on current plan (`PITR=false`).

#### Project A2 — `khizana-staging` (`vmyceieitfxunmcphrhk`) — Khizana Staging (removed)

- Exact project name (recorded): `khizana-staging`
- Exact project ref: `vmyceieitfxunmcphrhk`
- Organization ID (recorded in `khizana-sarh/supabase/.temp/linked-project.json`): `ipcdfalqrlsyjjejwfsx`
- Account identity / login method: `haidernassef4@gmail.com` (CLI session used for staging work)
- Region (recorded): Northeast Asia (Tokyo)
- Status: REMOVED. Evidence:
  - `supabase db query --remote vmyceieitfxunmcphrhk --read-only "select 1;"` returns `unexpected status 404: {"message":"Resource has been removed"}`.
  - `host vmyceieitfxunmcphrhk.supabase.co` returns NXDOMAIN.
  - `supabase projects list` for org `ipcdfalqrlsyjjejwfsx` no longer lists it.
- Creation date: not available in current evidence (NOT VERIFIED)
- GitHub repository / branch: same repo `PROG-ALONE/khizana-sarh`, local Supabase config under `staging/supabase/` (project_id `khizana-staging`). Supabase GitHub integration: NOT VERIFIED.
- Application URLs / deployments: staging Supabase was configured to accept `https://khizana.vercel.app/**` (redirect allow-list) and `https://khizana.vercel.app` as Site URL (per auth verification report). No Vercel env var pointed at staging in production (per deploy review).
- Database migration history: local staging migrations `0001`–`0005` (and hardening SQL) were pushed to this project during staging work. Remote migration tracking: NOT VERIFIED (project removed).
- Tables and row counts: staging baseline recorded in auth verification report (users 5→5, profiles 1→2, trial_records 1→2, khizana_states 0→4, licenses 0→0). Restore snapshot at `/tmp/khizana-staging-backup/` no longer present; only scattered `/tmp` artifacts remain.
- Auth users count (recorded): 5 at end of staging verification (personal data not exposed)
- RLS policies: staging received 0005/0006/0007/0008/0009 hardening during staging work (per staging docs). Current state: NOT VERIFIED (removed).
- Storage buckets: none detected (per inventory)
- Edge Functions: none
- Secrets (names only, per inventory): none listed for staging (NOT VERIFIED)
- Latest verified backup / restore evidence: staging restore drill precedent ~10.2s (40/40) recorded in production backup report. Durable staging backup: NOT VERIFIED (snapshot dir absent).

### 2.2 Account B — Organization `eblqbprfagzqchtuzdal` (`sarh.1448.2026@gmail.com`)

CLI access: BLOCKED. This account/organization is not authenticated in the current CLI session and was not accessible during any prior audit.

- Expected projects (per target allocation): Khizana, SARH.
- Khizana project in Org B: NOT VERIFIED (inaccessible). No project ref, name, region, status, or data available.
- SARH hosted project (`skdnerwznbdvmzxofngv`) is expected to belong here but access is BLOCKED.

### 2.3 GitHub-authenticated Supabase account

CLI access: BLOCKED. This account was not accessible during any prior audit.

- Expected projects: Dhura, Mihwer.
- Khizana project in this account: NOT EXPECTED (Khizana is not allocated to the GitHub account) and NOT VERIFIED.
- Dhura duplicate reference: BLOCKED (cannot resolve whether Dhura is one project with multiple org memberships or two separate projects).

## 3. Phase 2 — Duplication type determination

Evidence compared: schema, migrations, application references, data inventory, deployment configuration.

Findings:

- A. Two separate Khizana Supabase projects with different Project Refs: PARTIALLY PROVEN. Two distinct refs existed in Org A: `mvwvozsxgofppjjdcavt` (khizana-sarh, production) and `vmyceieitfxunmcphrhk` (khizana-staging, staging). They had different schemas/migration states (production had 0005/0008/0009; staging received additional hardening 0006/0007 and account-recovery migrations). They served different purposes (production user/licensing data vs. staging auth verification). They are NOT two production duplicates of the same app; one was the production database and one was a staging environment.
- B. One Khizana project confused with a different project/org: NOT PROVEN. The two refs are both legitimately Khizana (same repo, same migration lineage, same auth flows). No mislabeling evidence.
- C. Two application environments pointing to different Supabase projects: PROVEN. Production Vercel env (all environments) points to `mvwvozsxgofppjjdcavt`; staging work used `vmyceieitfxunmcphrhk`. The Khizana app reads `VITE_SUPABASE_URL` from env, so the two deployments/environments targeted two different Supabase projects.
- D. An old or staging Khizana project remains unused: PROVEN (with caveat). `vmyceieitfxunmcphrhk` (khizana-staging) is a staging environment, not production. It is now REMOVED (404 / NXDOMAIN / not in project list). It is no longer usable. Any remaining references in local config (`khizana-sarh/supabase/.temp/linked-project.json`, `staging/supabase/`) and `/tmp` artifacts are stale.

Conclusion on duplication type: The "duplicate" was a production project plus a staging project in the same organization (Org A), not two production databases. The staging project has since been removed. No second production Khizana database is verified to exist.

## 4. Phase 3 — Authoritative Khizana Production project

Authoritative production project: `mvwvozsxgofppjjdcavt` (`khizana-sarh`).

Evidence:
- Current production application configuration: Vercel env (Production/Preview/Development) all point to `mvwvozsxgofppjjdcavt` (per production backup report; values not recorded). The older Vercel project `khizana` carries these env vars; the newer `khizana-sarh` Vercel project has none.
- Verified production deployment: `https://khizana.vercel.app` (Vercel project `khizana`, deployment `dpl_56VPpBakiFs3wjAb4ktEsAnC3JAR`, Ready, 2026-12-13) and `https://khizana-sarh.vercel.app` (deployment `dpl_5ZNfKGZDZfLbkhC92SHtGes65pFd`, Ready, 2026-12-14).
- User and licensing data continuity: 1 auth user, 1 profile, 1 trial_record, 1 khizana_state, 0 licenses (verified 2026-12-17). Production backup contains 21 files with matching counts.
- Migration history: 0001–0004 applied, 0005/0008/0009 applied (tracked), 0006/0007/0010/0011 applied manually. 0005 enforces 48-hour trial entitlement; 0008 hardens default privileges; 0009 hardens auth triggers.
- Backup and restore evidence: encrypted logical backup verified (SHA256, decrypt exit 0, counts match). Restore drill not performed on production.
- Current application integration with SARH: Khizana app uses `VITE_SARH_STORE_URL` pointing to SARH project `skdnerwznbdvmzxofngv` for licensing/account linking; Khizana's own auth/data use `mvwvozsxgofppjjdcavt`. This matches the target (Khizana in Org B, SARH in Org B).

Selection based on name or creation date alone: NOT USED. Selection based on the evidence above.

If evidence is insufficient: The staging project `vmyceieitfxunmcphrhk` is not a production candidate (it is removed and was staging). Org B Khizana existence is NOT VERIFIED. If Org B contains a Khizana project not yet inventoried, both candidates must be compared before any transfer. Owner confirmation required in that case.

## 5. Phase 4 — Target organization mapping

See also `docs/SUPABASE-THREE-ACCOUNT-PROJECT-MAP.md`.

| Project | Current Ref | Current Organization | Target Organization | Proposed Action | Evidence |
|---|---|---|---|---|---|
| rukba-v2 | `ldfnrizwmnqepvmcwqmm` | `ipcdfalqrlsyjjejwfsx` (Org A) | Organization A | Keep | CLI inventory, migration list, RLS verified |
| khizana-sarh (Production Khizana) | `mvwvozsxgofppjjdcavt` | `ipcdfalqrlsyjjejwfsx` (Org A) | Organization B | Transfer required (approval needed) | Vercel env all → prod ref; backup verified; data counts; migration history |
| khizana-staging | `vmyceieitfxunmcphrhk` | `ipcdfalqrlsyjjejwfsx` (Org A) (recorded) | Not retained | None — already removed | 404 "Resource has been removed", NXDOMAIN, absent from project list |
| SARH hosted | `skdnerwznbdvmzxofngv` | Not verified (expected Org B) | Organization B | Verify access before mapping | `sarhsite/supabase-config.js` points to this ref; Org B access BLOCKED |
| Dhura | Not found in accessible scope | Unknown | Organization A and GitHub account | BLOCKED — resolve duplicate references | No Dhura ref in this repo; GitHub account inaccessible |
| Mihwer | Not found in accessible scope | Unknown | GitHub-authenticated account | BLOCKED | No Mihwer ref in this repo; GitHub account inaccessible |

Final desired allocation:
- Organization A (`ipcdfalqrlsyjjejwfsx`): Rakba (`ldfnrizwmnqepvmcwqmm`), Dhura.
- Organization B (`eblqbprfagzqchtuzdal`): Khizana (`mvwvozsxgofppjjdcavt` after transfer), SARH (`skdnerwznbdvmzxofngv`).
- GitHub-authenticated account: Dhura, Mihwer (independent identity preserved; no cross-product SSO).

## 6. Final decision

1. How many actual Khizana projects exist: ONE verified production project (`mvwvozsxgofppjjdcavt`). A second staging project (`vmyceieitfxunmcphrhk`) existed but has been removed. A Khizana project in Org B is NOT VERIFIED (inaccessible).
2. Their exact Project Refs: `mvwvozsxgofppjjdcavt` (production, exists); `vmyceieitfxunmcphrhk` (staging, removed).
3. Authoritative Production: `mvwvozsxgofppjjdcavt` (`khizana-sarh`).
4. Duplicate / old / staging: `vmyceieitfxunmcphrhk` (`khizana-staging`) — staging environment, now removed. Not a second production database.
5. Project to remain in Organization B: `mvwvozsxgofppjjdcavt` (after approved transfer). No transfer performed.
6. What must happen to the other project: `vmyceieitfxunmcphrhk` is already removed; clean up stale local references (`linked-project.json`, `staging/supabase/`, `/tmp` artifacts) after verification. The older Vercel project `khizana` and its env vars require a separate reconciliation decision (Vercel scope, not Supabase).
7. Safe transfer possible: POSSIBLE IN PRINCIPLE but BLOCKED — Org B account inaccessible, GitHub account inaccessible, owner approval required, restore drill on production not yet performed. No transfer, deletion, migration, or config change was made.
8. Backup and rollback evidence required:
   - Existing: encrypted logical backup `~/KhizanaBackups/prod/20261215T081300Z/` (SHA256 verified, 21 files, counts match, key stored separately, chmod 600).
   - Missing: production restore drill; full physical dump (pg_dump unavailable without DB password); migration reconciliation for 0006/0007/0010/0011; post-transfer verification of ref, users, tables, RLS, grants, secrets, functions, storage, GitHub, Vercel.
   - Rollback: revert 0005/0008/0009 policies and grants per documented SQL; restore from encrypted backup (logical only, RPO gap for writes after export); coordinated app rollback.

Status summary: Production project identified — PASS. Staging project removed — PASS (evidence: 404/NXDOMAIN). Org B Khizana existence — NOT VERIFIED (BLOCKED on access). Transfer performed — NOT DONE. Production changes made — NONE.
