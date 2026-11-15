# Upwork Read-Only Sync: Design

Date: 2026-11-02
Status: awaiting owner approval

## Intent

Freelancers using TimeTrakr type in hours, estimate fees and record withdrawals by hand, even
though Upwork already has the true figures. This feature brings those figures into the pages
TimeTrakr already has, so the dashboard, weekly view, history and tax pages show real numbers
without manual entry.

The owner's request: import hours, track withdrawals, use real fees and taxes, track current
projects, everything shown according to the existing website. Nothing is added to or removed
from Upwork.

## Goals

- Import hours per day per contract as time entries.
- Replace estimated fees, GST and withholding with the real invoiced amounts.
- Import withdrawals and their fees into the existing withdrawals history.
- Keep Upwork available funds up to date automatically.
- Show active Upwork contracts as TimeTrakr projects.
- Sync daily, plus a "Sync now" button.

## Non-goals

- Writing anything to Upwork: no time logging, messages, contract changes or withdrawals.
- Using the Upwork MCP in the product. MCP outputs cannot be kept beyond 30 days (Terms 8.6),
  and these are long-lived tax records.
- Agency accounts, client accounts and multi-currency Upwork accounts.
- Bank statement import. It may conflict with Terms 5.14 and needs its own review.
- AI features over synced data (Terms 5.3, 9.6).
- Charging for this feature. See "Public launch gate".

## Anti-goals

The feature has failed, even if it technically works, if any of these happen:

- Hours or money are counted twice.
- A synced figure silently disagrees with Upwork.
- Existing manual or CSV entries are changed.
- The app asks for an Upwork password, session or user-supplied API key (Terms 6.4).
- It relies on scraping or a browser extension (Terms 5.2).

## Constraints

- Upwork access uses the official API with a Upwork-approved app and per-user OAuth.
- An API key does not exist yet. Upwork's API docs returned 403 during research, so exact
  GraphQL operations, OAuth scopes, token lifetimes and rate limits are unconfirmed.
- Response shapes below were observed through Upwork's MCP (`vendorContracts`,
  `contractTimeReport`, `transactionHistory`) and may differ in the API.
- Vercel functions stop at 60 seconds (`vercel.json`).
- The Neon HTTP driver is in use, so every write must be safe to repeat rather than relying on
  a long transaction.
- All queries stay scoped by `userId`, and all Drizzle queries stay in `server/storage.ts`.

## How data maps onto the site

| Upwork data | TimeTrakr destination | Rule |
|---|---|---|
| Timesheet row | `timeEntries` | One entry per contract per day. `minutes` = rounded `totalHoursWorked * 60`, `grossUsd` = `totalCharges`. |
| Hourly invoice, service fee, GST, withholding | The week's `timeEntries` | Replace estimates with actuals (below). |
| Fixed-price, bonus and other money rows | `timeEntries` with `minutes: 0` | One entry per transaction, as CSV import does today. |
| Withdrawal and its fee | `withdrawals` | See "Withdrawals". |
| Available balance | `users.availableFunds` | Overwritten on each sync. |
| Contract | `projects` | See "Projects". |

### Estimated, then actual

Hours appear daily, but real fees exist only once Upwork invoices the week. The site stores
money per entry, and its pages sum those entries, so:

1. A new timesheet row uses the user's `deductions` percentages, marked `estimated`.
2. When the invoice arrives, its real service fee, GST and withholding are split across that
   contract's entries for that week in proportion to `grossUsd`. Entries become `actual`.
3. The last entry absorbs rounding, so the week matches the invoice to the cent.
4. If the entries and the invoice differ by more than $0.05, leave them `estimated` and list
   the week under "Needs review".

Field mapping: service fee to `deductionService`, GST to `deductionGst`, withholding to
`deductionTds`. `deductionTransfer` stays 0, as manual entries do today, because withdrawal
fees live on withdrawals. This keeps the tax page working without changes.

Rows are linked as follows:

- Timesheets and transactions join on **`termId`, not contract id**. They differ for at least
  one real contract.
- Withholding rows point to the hourly invoice by `Ref ID`.
- GST rows point to the service fee row by `Ref ID`.
- Hourly invoices carry the contract and week in their description.

If the API exposes structured fields for these links, use those instead of parsing text.

### Rows that change

- Timesheet rows can change until invoiced. Each sync re-reads the last 21 days, updates
  `estimated` entries and deletes `estimated` entries Upwork no longer returns.
- `actual` entries are never changed by timesheet data.
- Each sync re-reads the last 35 days of transactions to catch late rows.
- Refunds and adjustments become their own entries, allowing negative amounts.
- Unknown transaction types are never guessed. They go to "Needs review" and stay out of totals.

### Exchange rate

Synced entries use the user's `currencySettings.usdToInr` at first import and keep it, matching
the site's snapshot rule.

### Withdrawals

- `withdrawalAmount` = the Upwork withdrawal row. `transactionFee` = the matching fee row.
- `netEarnings` = the two added together.
- Pair the rows by date and adjacent `recordId`.
- Status: `SUCCESS` maps to `received`, in-progress states to `pending`, anything else to
  "Needs review".
- Never store Upwork's description, because it includes a masked bank account number.

This assumes the fee is charged on top of the withdrawal. Confirm against one real bank credit
during live testing.

### Projects

- At connection, the user matches each active contract to an existing project or creates a new
  one. Same-name matches are preselected.
- Later contracts create projects automatically.
- Clean titles: strip a leading `Title:` and line breaks. If two share a name, add the client
  name.
- A user's project rename is kept.
- `rate` comes from the timesheet rate, and `type` from the contract.
- Add `status` (`active` or `closed`). Closed Upwork projects remain in history but leave the
  manual entry picker.

## Avoiding double counting

- The user picks a **sync start date** when connecting, defaulting to the day after their
  latest existing entry. Nothing before it is imported, and existing rows are never touched.
- The first sync shows a preview with counts, totals and any dates overlapping manual entries.
  Nothing is saved until the user confirms.
- While connected, Upwork-format rows in the CSV entry import dated on or after the sync start
  are skipped and reported.
- Every synced row has a stable external id with a unique index per user, so repeat syncs
  update rather than duplicate.
- Synced entries, withdrawals and the available funds value show an "Upwork" badge and are
  read-only. Synced projects cannot be deleted while connected, because deletion cascades to
  their entries and the next sync would recreate them.

## Schema changes

- `timeEntries`: `source` (`manual`, `csv`, `upwork`), `externalId`, `upworkTermId`,
  `deductionStatus` (`estimated`, `actual`), with unique `(userId, externalId)`.
- `withdrawals`: `source`, `externalId`, with unique `(userId, externalId)`.
- `projects`: `source`, `externalId`, `status`, with unique `(userId, externalId)`.
- New `upwork_connections`: `userId` (unique), `upworkUserId`, `orgUid`, encrypted access and
  refresh tokens, `expiresAt`, `status` (`active`, `needs_reconnect`), `syncStartDate`,
  `backfillCursor`, `lastSyncAt`, `lastSyncError`, `consentAt`, `consentVersion`.
- New `upwork_review_items`: `userId`, `externalId`, `reason`, plain amount and date only.

Existing rows default to `source = manual`, which stays accurate because CSV rows are not
identifiable today. New CSV imports set `csv`.

## Connection and sync flow

1. Settings gains an Upwork section. A logged-in user reads the consent text and connects via
   Upwork OAuth with a CSRF `state`. This links an account and is not a login method.
2. Tokens are encrypted with AES-256-GCM using a new `UPWORK_TOKEN_KEY` env var.
3. The user picks the freelancer account, matches projects and chooses the sync start date.
4. Backfill runs in date chunks and saves `backfillCursor`, so a 60-second cutoff just resumes.
   The API window is at most 53 weeks per request.
5. `/api/crons/upwork-sync` runs daily, protected by `CRON_SECRET`. It handles the
   longest-unsynced users first and stops before the time limit.
6. "Sync now" is limited to once per 5 minutes per user.
7. If token refresh fails, status becomes `needs_reconnect` and Settings shows a reconnect prompt.
8. Sync requests only fields it uses (Terms 4.2) and retries on rate limiting without
   evading limits.

All Upwork API calls sit behind one client interface so the mapping logic can be tested with
fixtures before a key exists.

## Disconnecting

Offer a data export first, then revoke tokens and delete all `source = upwork` entries and
withdrawals, review items, the connection and `availableFunds`. Delete projects created by sync
unless they hold manual entries. Those, and projects linked at connection, stay and are unlinked.
Manual and CSV data remains. The UI must warn that synced tax history is removed (Terms 8.7).

## Consent and legal pages

- Consent text states what is imported, why, how long it is kept and how to delete it (Terms 8.5).
- `privacy.tsx` adds the same, plus AI use (none) and sub-processors (Terms 9.4).
- UI says "Connect Upwork" with no Upwork logo and no suggestion of endorsement (Terms 5.12d).

## Rollout

The feature is limited by a `UPWORK_SYNC_USER_IDS` env allowlist, not by plan. It starts with
the owner only and has no Pro gate.

### Public launch gate

Do not open it to other users until all of these are done:

- API key approved for a public app, with third-party use stated in the application.
- Written consent from Upwork for charging (Terms 14.2), or a decision on a free model that
  Upwork accepts.
- App moved to a domain without "upwork" in it.
- Security items covered: encryption at rest for synced data, logging and monitoring, an
  incident process, sub-processor agreements (Terms 9.9, 10.2) and the annual attestation
  (Terms 10.5).
- Legal review of the terms, including the uncapped indemnity (Terms 21).

CSV import remains as the fallback if Upwork ends API access (Terms 17.4, 18.2).

## Done means

- A week's entries match Upwork's weekly summary for billed, fee, tax and earned amounts.
- Day and contract hours match Upwork's timesheets.
- Withdrawals match Upwork's transactions and one real bank credit.
- Available funds matches Upwork.
- Running sync twice changes nothing.
- Existing manual entries are identical before and after connecting.
- After disconnecting, no Upwork-sourced rows or tokens remain.
- Fixtures are synthetic and contain no real client data.

## Prerequisites only the owner can do

- Apply for the API key. This needs a verified Upwork identity.
- Confirm the withdrawal fee assumption against one real bank credit.

## Left to the builder

- Final GraphQL queries, scopes and token handling once the key arrives.
- Sync module layout and whether cron shares code with "Sync now".
- Badge and "Needs review" presentation, following existing UI patterns.
- How `date` is stored so an Upwork worked date does not shift a day or a financial year in IST.

## Calls made without owner input

- Estimated-then-actual entries, split across the week in proportion to gross.
- The 21-day and 35-day re-read windows.
- Read-only synced rows.
- Disconnect removes synced data.
- Exchange rate fixed at first import.
- Allowlist rollout with no Pro gate for now, since the Pro question was not answered.
- CSV parser bugs at `server/routes.ts:871` and `:883` stay out of this project.
