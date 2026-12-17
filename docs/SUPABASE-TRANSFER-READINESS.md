# Supabase Transfer Readiness

Date: 2026-12-17
Repository: `PROG-ALONE/SarhSite`

## Verified access

- Current CLI account: `haidernassef4@gmail.com`
- Accessible organization: `Sarh` (`ipcdfalqrlsyjjejwfsx`)
- Accessible projects:
  - `rukba-v2` (`ldfnrizwmnqepvmcwqmm`)
  - `khizana-sarh` (`mvwvozsxgofppjjdcavt`)

## Proposed transfer requiring approval

1. Transfer `khizana-sarh` (`mvwvozsxgofppjjdcavt`) from Organization A to Organization B.
   - Risk: project ref must remain unchanged; Auth, RLS, storage, secrets, and billing must be verified after transfer.
   - No transfer has been performed.

## Blocked transfers

- SARH hosted project (`skdnerwznbdvmzxofngv`) cannot be verified or transferred until Organization B access is available.
- Dhura and Mihwer cannot be inventoried or transferred until the GitHub-authenticated account is accessible.

## Approval gate

Stop before any of these actions:
- Project transfer.
- Organization membership or ownership change.
- Billing or subscription change.
- Auth, RLS, grants, secrets, or database changes.
- Migration execution.
- Project creation or deletion.

## Rollback and verification plan

After an approved transfer:
- Confirm the project ref is unchanged.
- Confirm database availability and table counts.
- Confirm Auth users and sessions.
- Confirm storage buckets and objects.
- Confirm secrets names.
- Confirm Edge Functions.
- Confirm GitHub integration.
- Confirm application connectivity.
- Confirm billing and organization ownership.

No production changes have been made.
