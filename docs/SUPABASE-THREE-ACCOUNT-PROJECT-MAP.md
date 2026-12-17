# Supabase Three-Account Project Map

Date: 2026-12-17
Repository: `PROG-ALONE/SarhSite`
Mode: READ ONLY. No transfers, creation, deletion, migrations, Auth, RLS, grants, secrets, GitHub, or deployment changes were made.

## 1. Account and organization definitions

### Account 1 — Organization A
- Organization ID: `ipcdfalqrlsyjjejwfsx`
- Organization name: `Sarh`
- Account: `haidernassef4@gmail.com`
- Login method: email/password (Supabase CLI, keychain session)
- Access status: PASS (accessible in current CLI session)
- Target projects: Rakba, Dhura

### Account 2 — Organization B
- Organization ID: `eblqbprfagzqchtuzdal`
- Account: `sarh.1448.2026@gmail.com`
- Login method: email/password (not authenticated in this session)
- Access status: BLOCKED
- Target projects: Khizana, SARH

### Account 3 — GitHub-authenticated Supabase account
- Account: GitHub-authenticated (separate identity; must remain independent)
- Login method: GitHub OAuth
- Access status: BLOCKED
- Target projects: Dhura, Mihwer

## 2. Verified project inventory

### Organization A — `ipcdfalqrlsyjjejwfsx` (accessible)

| Project name | Project Ref | Region | Created (UTC) | Status | Notes |
|---|---|---|---|---|---|
| rukba-v2 | `ldfnrizwmnqepvmcwqmm` | Northeast Asia (Tokyo) | 2026-12-17 09:13:42 | ACTIVE_HEALTHY | Rakba database; already in target org |
| khizana-sarh | `mvwvozsxgofppjjdcavt` | Northeast Asia (Tokyo) | 2026-12-11 18:27:19 | ACTIVE_HEALTHY | Khizana Production; must transfer to Org B |
| khizana-staging | `vmyceieitfxunmcphrhk` | Northeast Asia (Tokyo) (recorded) | NOT VERIFIED | REMOVED | 404 "Resource has been removed", NXDOMAIN, absent from project list |

### Organization B — `eblqbprfagzqchtuzdal` (BLOCKED)

No project inventory available. Expected projects: Khizana, SARH.

| Project name | Project Ref | Region | Status | Notes |
|---|---|---|---|---|
| Khizana | NOT VERIFIED | NOT VERIFIED | BLOCKED | Expected to be created or received via transfer |
| SARH | `skdnerwznbdvmzxofngv` (expected) | NOT VERIFIED | BLOCKED | Referenced by `sarhsite/supabase-config.js`; access not verified |

### GitHub-authenticated account (BLOCKED)

No project inventory available. Expected projects: Dhura, Mihwer.

| Project name | Project Ref | Region | Status | Notes |
|---|---|---|---|---|
| Dhura | NOT VERIFIED | NOT VERIFIED | BLOCKED | Duplicate references unresolved |
| Mihwer | NOT VERIFIED | NOT VERIFIED | BLOCKED | Must keep independent auth; no SSO with SARH |

## 3. Khizana projects specifically

| Project name | Project Ref | Current Org | Account | Purpose | Status |
|---|---|---|---|---|---|
| khizana-sarh | `mvwvozsxgofppjjdcavt` | `ipcdfalqrlsyjjejwfsx` (Org A) | `haidernassef4@gmail.com` | Khizana Production | EXISTS — must transfer to Org B |
| khizana-staging | `vmyceieitfxunmcphrhk` | `ipcdfalqrlsyjjejwfsx` (Org A) (recorded) | `haidernassef4@gmail.com` | Khizana Staging | REMOVED (404/NXDOMAIN) |
| Khizana (Org B) | NOT VERIFIED | `eblqbprfagzqchtuzdal` (Org B) | `sarh.1448.2026@gmail.com` | Expected Khizana | NOT VERIFIED / BLOCKED |

## 4. Target mapping table

| Project | Current Ref | Current Organization | Target Organization | Proposed Action | Evidence | Status |
|---|---|---|---|---|---|---|
| rukba-v2 | `ldfnrizwmnqepvmcwqmm` | `ipcdfalqrlsyjjejwfsx` | Organization A | Keep | CLI inventory; migrations 5; RLS own-row | PASS |
| khizana-sarh (Production Khizana) | `mvwvozsxgofppjjdcavt` | `ipcdfalqrlsyjjejwfsx` | Organization B | Transfer after approval | Vercel env all → prod ref; encrypted backup verified; 1 user/1 profile/1 trial; migrations 0005/0008/0009 | BLOCKED (access/approval) |
| khizana-staging | `vmyceieitfxunmcphrhk` | `ipcdfalqrlsyjjejwfsx` (recorded) | Not retained | None — already removed | 404 "Resource has been removed"; NXDOMAIN; absent from list | PASS (removed) |
| SARH hosted | `skdnerwznbdvmzxofngv` | Not verified (expected Org B) | Organization B | Verify access before mapping | `sarhsite/supabase-config.js` | BLOCKED |
| Dhura | Not found | Unknown | Organization A and GitHub account | Resolve duplicate references | No Dhura ref in repo; GitHub account inaccessible | BLOCKED |
| Mihwer | Not found | Unknown | GitHub-authenticated account | Inventory after access | No Mihwer ref in repo | BLOCKED |

## 5. Desired final allocation

- Organization A (`ipcdfalqrlsyjjejwfsx`, `haidernassef4@gmail.com`): Rakba (`ldfnrizwmnqepvmcwqmm`), Dhura.
- Organization B (`eblqbprfagzqchtuzdal`, `sarh.1448.2026@gmail.com`): Khizana (`mvwvozsxgofppjjdcavt` after approved transfer), SARH (`skdnerwznbdvmzxofngv`).
- GitHub-authenticated account: Dhura, Mihwer (independent identity and project ownership preserved; no cross-product SSO with SARH).

## 6. Khizana placement rule

Khizana must exist only in Organization B. It is currently in Organization A under ref `mvwvozsxgofppjjdcavt`. No transfer, membership, billing, Auth, RLS, grants, secrets, migration, or deployment change has been made. The staging variant `vmyceieitfxunmcphrhk` is already removed and is not retained.

## 7. Blocking items

1. Organization B (`eblqbprfagzqchtuzdal`) is inaccessible — Khizana/SARH inventory in Org B NOT VERIFIED.
2. GitHub-authenticated account is inaccessible — Dhura/Mihwer inventory NOT VERIFIED; Dhura duplicate references unresolved.
3. Owner approval required before any transfer of `mvwvozsxgofppjjdcavt`.
4. Production restore drill not performed (backup exists and verified, but no restore test on production).
5. Migration reconciliation incomplete for `0006`, `0007`, `0010`, `0011` (applied manually, not CLI-tracked).
6. Stale local references to removed staging project should be cleaned up after verification (not done in this read-only audit).

## 8. Safety result

No project was transferred, created, deleted, renamed, or reconfigured. No database writes, migrations, Auth, RLS, grants, or secrets changes were made. No GitHub disconnection, deployment, commit, push, merge, or force-push was performed. No existing files were modified except the two requested audit reports.
