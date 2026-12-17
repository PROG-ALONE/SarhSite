# Supabase Target Organization Map

Date: 2026-12-17
Repository: `PROG-ALONE/SarhSite`

## Target ownership

### Organization A
- Organization ID: `ipcdfalqrlsyjjejwfsx`
- Account: `haidernassef4@gmail.com`
- Required projects: Rakba, Dhura

### Organization B
- Organization ID: `eblqbprfagzqchtuzdal`
- Account: `sarh.1448.2026@gmail.com`
- Required projects: Khizana, SARH

### GitHub-authenticated account
- Required projects: Dhura, Mihwer
- Must remain separate from both email/password accounts.

## Current verified mapping

| Project | Current ref | Current organization | Target organization | Status |
|---|---|---|---|---|
| rukba-v2 | `ldfnrizwmnqepvmcwqmm` | `ipcdfalqrlsyjjejwfsx` | Organization A | Already in target |
| khizana-sarh | `mvwvozsxgofppjjdcavt` | `ipcdfalqrlsyjjejwfsx` | Organization B | Transfer required, approval needed |
| SARH hosted | `skdnerwznbdvmzxofngv` | Not verified in this audit | Organization B | Verify access before transfer/mapping |
| Dhura | Not found in accessible scope | Unknown | Organization A and GitHub account | BLOCKED: duplicate references must be resolved |
| Mihwer | Not found in accessible scope | Unknown | GitHub-authenticated account | BLOCKED |

## Khizana rule

Khizana must exist only in Organization B. It is currently in Organization A under ref `mvwvozsxgofppjjdcavt`. No transfer or membership change has been made.

## Dhura duplicate reference resolution

The duplicate Dhura references cannot be resolved from this repository alone. Possible explanations:
- Two separate projects.
- One project with multiple organization memberships.
- A project that needs transfer.
- An old or unused project.

No guess was made. Access to the GitHub-authenticated account and Organization B is required before choosing an action.

## Safety result

No project was transferred, renamed, deleted, or reconfigured.
