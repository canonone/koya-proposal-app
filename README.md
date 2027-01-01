# AI Proposal App (Week 3)

Next.js (App Router) + Supabase + Claude. See `DESIGN.md` for the design and `docs/brief/PRD.md` for the brief.

## Install and run

```bash
npm install
cp .env.example .env.local   # then fill in your own values; never commit .env.local
npm run dev                  # http://localhost:3000
npm run build                # production build check
```

## Environment variables

See `.env.example`. Step 1 needs only the three Supabase values:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` (publishable key)
- `SUPABASE_SERVICE_ROLE_KEY` (server only)

The rest (`ANTHROPIC_API_KEY`, `EMAIL_PROVIDER`, `SMTP_*`, `RESEND_API_KEY`, `APP_BASE_URL`) are used in later steps.

## Database migration

1. Open your Supabase project, go to **SQL editor**.
2. Paste the contents of `supabase/migrations/0001_init.sql` and review it.
3. Run it. It creates the six tables, the new-user profile trigger, row level security (read-only policies), and the private `proposal-materials` bucket.
4. Create your first users under **Authentication > Users** (public sign-ups should be off). New users get the `salesperson` role. Later migrations: `0002_section_versions.sql`, `0003_send_guard.sql` and `0004_roles_and_profiles.sql` (roles, see below), each reviewed and run the same way, in order.

## Step 2: intake and supporting material

- `/proposals` lists proposals (salesperson: own, manager and admin: all, enforced by row-level security). `/proposals/new` is the intake form (salespeople only). `/proposals/[id]` shows the intake, materials and status.
- Supporting material: pasted text, or `.txt`, `.md`, `.pdf` files (max 4 MB each and about 4 MB in total per submit, 3 files per proposal), checked on the server. PDF text is extracted with `unpdf` (no native binaries). Scanned or corrupt PDFs are rejected with a message. Originals go to the private `proposal-materials` bucket.
- Tests: `npm test` (vitest; validation functions only, no keys needed).

## Step 3: generation

- On `/proposals/[id]` the owner presses **Generate proposal**. One Claude call returns six sections as JSON (`src/lib/generation/`). The key is read from `ANTHROPIC_API_KEY` on the server only.
- Optional env vars: `CLAUDE_MODEL` (default `claude-sonnet-5-5`), `CLAUDE_MAX_TOKENS` (default 8000), `CLAUDE_EFFORT` (`low` | `medium` | `high`, default `low`).
- Checks after generation: every `[TO CONFIRM: field]` becomes a gap, and every digit-based number, amount or date that is not in the intake or the supporting material becomes an "unsupported number" warning. Number words (for example "six weeks") are not checked. Results are stored in `proposals.gaps`.
- One automatic retry if the reply is not valid JSON. If Claude is unreachable or still invalid, the six sections are filled from the proposal template and each starts with "Template draft, not AI-written." The reason is shown.
- Every run writes a `generate` event (model, tokens, latency, attempts, fallback used, failure reason).
- To test the fallback, blank `ANTHROPIC_API_KEY` in `.env.local`, restart the dev server and press Generate on a new proposal.
- Unit tests mock Claude (`npm test`); none call the real API.

## Step 4: editing, regeneration, versions, dismissals

**Run the migration first.** Review `supabase/migrations/0002_section_versions.sql`, then run it in the Supabase SQL editor (after `0001`). It adds `save_section_version` and `set_current_section_version`, which lock the proposal row so two quick saves cannot leave two current versions. Both are executable by `service_role` only.

On `/proposals/[id]`, the owning salesperson can, while the status is `draft` or `changes_requested`:

- **Edit** a section's markdown. Saving creates a new version (source `manual`).
- **Regenerate** one section with an optional instruction (up to 500 characters). Only that section is asked of Claude, with the intake, materials and the current proposal as context. Two attempts at most. If both fail, the current version is kept, the error is shown and a failure event is written. Template text is never substituted.
- **Make current** on an earlier version (undo). Versions are never deleted.
- **Dismiss** an `unsupported_number` or `other_placeholder` finding, with an optional reason. A `gap` (`[TO CONFIRM: <intake field>]`) cannot be dismissed; edit the text to remove it.
- **Edit intake** (`/proposals/[id]/edit`). Sections are not changed; the page shows "Intake changed after generation; regenerate sections to apply it".

After each change, only that section's gaps and warnings are recomputed (pricing amounts must still match `estimated_pricing`). Dismissals on a section are cleared when its text changes.

Managers, admins, non-owners, and proposals in `pending_approval`, `sending`, `sent` or `send_failed` are refused on the server. Changing an `approved` proposal returns it to `draft` and clears `approved_by`, `approved_at` and `approval_comment`.

Tests: `npm test` (Claude mocked; an in-memory store mimics the SQL locking).

## Step 5: submit, approve, request changes

No new migration. Everything uses the tables from `0001`.

- **Submit** (owner, `draft` or `changes_requested`): the button is on `/proposals/[id]`. It needs all six sections and is refused while any `[TO CONFIRM: <intake field>]` gap is open or any unsupported number is not dismissed. A dismissed number counts as resolved (the reason is optional). `other_placeholder` notes never block. The refusal lists each blocker with its section. On success the status becomes `pending_approval`, `approval_round` goes up by 1, and a `submit` event stores the version number of each section. The proposal is then read-only with a "Waiting for approval" banner.
- **Approvals** (manager only): `/approvals` is the queue (client, company, salesperson, submitted time). The nav shows an "Approvals" link with the pending count. `/approvals/[id]` is a read-only review with two forms: **Approve** (optional comment) and **Request changes** (comment required).
- **Rules, enforced on the server:** only a manager can decide; a manager cannot decide on a proposal they created; the status must be `pending_approval`. Approve and request changes each use one conditional update (`where status = 'pending_approval'`), so two clicks or two managers cannot both act. The loser sees "This proposal was already handled."
- **Request changes** sets `changes_requested` and stores the comment. The owner sees "Changes requested by <email>: <comment>" and can edit again with the step 4 rules. Approving sets `approved_by`, `approved_at` and `approval_comment`; the owner sees "Approved by <email> on <date>". Editing an approved proposal (step 4) returns it to `draft`, clears those fields and removes the banner.
- **Failures:** every failure writes a `failure` event with the step name and the real message. A blocked submit and a real error (for example a database error) also set `last_error`. Refused roles and lost races are logged but do not set `last_error`.
- Tests: `npm test` (mocked; an in-memory store mimics the conditional update).
- **Managers are emailed on submit.** After the status changes to `pending_approval`, every profile with role `manager` and an email address gets "Proposal awaiting approval: <company>" with the salesperson, the company and a link to `APP_BASE_URL/proposals/<id>` (login required). It is best effort and runs after the response (`after()`), so it can never fail or delay the submit. It is sent at most once per approval round. The result is a `submit` event whose `details.event` is `notify_managers` (success or failure, with the real error); failures are also written to the server log as JSON. It uses the same `EMAIL_PROVIDER` settings as the client email. The `step` column only allows the values from migration `0001`, so no new step name was added.

## Step 6: client page, print-to-PDF, email, double-send guard

**Run `supabase/migrations/0003_send_guard.sql` first** (after review, in the Supabase SQL editor). It lets `send_attempts.outcome` be `pending` and adds a unique index that allows only one successful attempt per idempotency key. Until it runs, Send fails safely: the attempt cannot be recorded, so no email is sent.

Environment variables (names only, see `.env.example`): `EMAIL_PROVIDER` (`mailtrap` or `resend`), `EMAIL_FROM`, `APP_BASE_URL`, and for Mailtrap `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, or for Resend `RESEND_API_KEY`. Restart the dev server after changing them.

- **Client page** `/p/<share_token>`: public, no sign-in, not indexed. It is available only when the status is `approved`, `sending`, `sent` or `send_failed`; any other status or an unknown token shows "This proposal is not available". It shows the six sections at the versions recorded in the `approve` event (not the newest), "Proposal for <company>", "Prepared by <salesperson>, Koya Talent", the approval date and a **Print / Save as PDF** button (A4, button and navigation hidden when printing). It never shows gaps, warnings, dismissals, comments, materials or other intake fields. If it cannot be rendered, the client sees a plain error, a `document` failure event is written, and the salesperson sees the error on the proposal page.
- **Send** (owner only; status `approved` or `send_failed`): 1) the current version of every section must equal the approved versions; 2) one conditional update claims the send (`approved` or `send_failed`, or a `sending` claim older than 5 minutes); 3) a `send_attempts` row is written as `pending` with the key `<proposal_id>-<approval_round>`, a `document` event says the page is ready, the email is sent, and the row becomes `success` (with the provider message id) or `failure` (with the real error). Success sets `sent`; failure sets `send_failed`, `last_error` and a **Retry** button that reuses the same key. If a success already exists for the key, Retry finishes the status without sending again.
- **Mailtrap** is a sandbox: the email is captured in the Mailtrap inbox and is not delivered to the client. The sent banner says so. The Resend provider is implemented but not tested live.
- If an event cannot be written, the error goes to the server log (one JSON line) and the page shows it ("The action succeeded but could not be logged: ...").
- Tests: `npm test` (email and Claude mocked; no real email is ever sent).

- **Client accept and comments** (`/p/<token>`, no login, only while the status is `sent`): an "Accept proposal" button and an optional plain-text comment box (max 1000 characters, at most 5 comments per proposal). The server action checks the token itself and refuses any other status. Accepting writes one `client_accepted` event (a second click shows "Already accepted."); each comment writes a `client_comment` event with the text. Both are stored as `document` events with `details.event` set to the name (the `step` column only allows the values from migration `0001`, so there is no migration). The status model is unchanged. Text is stored as typed and always shown as text (React escapes it; the email HTML escapes it). Concurrent clicks are resolved by reading the events back in order: the first acceptance wins and comments past the fifth are removed again.
- **The salesperson is emailed** ("Client accepted: <company>" or "Client commented: <company>", with a link to the proposal) after the response. It is best effort: a failure is a `notify_salesperson` event plus a JSON line in the server log, and never fails the client's action. The proposal page shows "Client accepted on <date>" and the client's comments at the top of the Activity panel; the admin log lists the events.

- **Client link access code (optional).** Set `LINK_CODE_SECRET` (server only, any long random string) to turn it on. The code is **calculated, never stored**: 10 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, derived from HMAC-SHA256(secret, id of the proposal's latest successful send attempt). The client email shows it next to the link ("You will be asked for this code when you open the link."); it is computed from the id of the attempt being sent, so it matches the attempt that becomes the latest success. A re-send therefore gives a new code and the old one stops working. `/p/<token>` then shows only a code form until the code is entered (case, spaces and dashes are ignored; compared with `timingSafeEqual`). A wrong code gives "That code is not correct." after about a second. A correct one sets an httpOnly, secure, sameSite=lax cookie for that link's path only, valid 24 hours (the expiry is inside the signed value, so the server enforces it). Accept and comment need the same cookie. Unknown or unavailable links still show the normal "not available" page, and a proposal that has not been sent yet (no code exists) stays open. The owner, managers and admins see a "Client access code" row once the status is `sent`. Without `LINK_CODE_SECRET` the feature is off (no code, page open) and one warning is written to the server log; sending never breaks. `/p/*` is served with `Referrer-Policy: no-referrer` and the noindex robots tag.

## Step 7: log page, error lifecycle, deploy readiness

- **Log page** `/log` (**admin only**, shown in the navigation only to admins). It is read with the signed-in user's own Supabase client, so row-level security decides access. Managers and salespeople see the Activity panel on each proposal instead (time, person, step, outcome, message; no JSON). Events are newest first, 50 per page with Previous and Next. Filters: failures only, step, and a search on client or company name. Times are UTC. Failed rows are highlighted, and each row expands to show the details JSON (model, tokens, latency, `attempt_log` and so on). The **Send attempts** tab lists `send_attempts` with outcome, idempotency key, provider message id and error. `/log?proposal=<id>` shows one proposal.
- **Activity panel** on each proposal: the last 15 events, collapsed, with a link to the log for that proposal.
- **Error lifecycle:** `last_error` is shown as a banner (step, message, time in UTC). It is cleared only when the **same step** next succeeds: generate, regenerate, edit, intake, submit, send, and approve or request changes (either one resolves a decision error). A success in another step leaves it. A `document` error (the client page could not render) is cleared when the client page next renders.
- **Stuck send:** under 5 minutes a "send is in progress" notice is shown. Over 5 minutes the banner says "A send started N minutes ago and may be stuck. You can retry now." and the owner gets a Retry button (the SQL claim function allows taking over a claim older than 5 minutes). An unexpected error before the email is started releases the claim as `send_failed`.
- **Errors:** `src/app/error.tsx` shows a short message and the error digest, never a stack trace. `src/instrumentation.ts` writes each server error as one JSON line (digest, message, route, a few stack lines, no headers or cookies), so the digest on screen matches a log line. `src/app/not-found.tsx` is the friendly 404.
- **Deploy:** `maxDuration = 60` is set on `/proposals/[id]`, the page whose server actions call Claude (generate, regenerate) or send email. The per-file material limit is now **4 MB** because Vercel limits a request body to about 4.5 MB. Note that one upload of several files can still pass 4.5 MB in total; upload large files one at a time.
- Tests: `npm test` (log query plan, last_error per step, stale-send rule at 4, 5 and 6 minutes, the 4 MB limit).

### Step 7 fixes: upload total and Claude time budget

- **Uploads:** besides 4 MB per file, all files in one submit together are limited to about 4 MB (new-proposal form and add-material). The message is "Uploads are limited to about 4 MB per submit. Add large files one at a time." The limit of 3 files per proposal is unchanged.
- **Claude time budget:** each attempt (generation and regeneration) is limited by `CLAUDE_TIMEOUT_MS` (default 25000). A timed-out attempt, or an attempt that took more than 20 seconds and returned an invalid reply, is **not retried**. Generation then uses the labelled template fallback. Regeneration reports `timeout: Claude did not answer within N seconds`, keeps the current version and sets `last_error`. A retry only gets what is left of a 50-second budget, so the action finishes in about 45 seconds in the worst case with the defaults (the page allows 60). The reason `timeout` is recorded in the event details (`timed_out`) and in each `attempt_log` entry. SDK-level retries are turned off so they cannot use up the budget.
- **Quick retry of API failures:** a 429, 500, 502, 503 or 529 response, or a dropped connection, is retried once when the failed attempt took under 10 seconds and at least 25 seconds of the 50-second Claude budget remain. A 401 or 400 is never retried (generation goes straight to the template, regeneration reports the error). The HTTP status is recorded as `error_status` in each `attempt_log` entry. Timeouts and invalid replies follow the rules above.

## Roles, accounts and password reset

**Roles** (each person has exactly one):

| Role | Can do |
|---|---|
| `salesperson` | Create, generate, edit, regenerate, submit and send **their own** proposals. |
| `manager` | See all proposals; approve or request changes (not on their own). Cannot create proposals. |
| `admin` | See all proposals **read-only**, the log, usage and users. Manages accounts. The server refuses every proposal change for an admin. |

**Migration 0004** (`supabase/migrations/0004_roles_and_profiles.sql`; review, then run it in the SQL editor; safe to re-run). It renames the `approver` role to `manager`, adds `admin`, redefines `is_approver()` (it now means "can read all proposals": manager or admin), and creates the `admin_log` table (admin read only).

**First admin.** No admin exists after the migration. Promote one account once, in the SQL editor (after that, admins manage roles in the app):

```sql
update public.profiles set role = 'admin' where email = '<admin email>';
```

- **Users** (`/admin/users`, admins): list users, create a user (email, full name, role, temporary password of at least 12 characters; **Generate** fills a random one and it is shown once), change another user's role, reset another user's password. You cannot change your own role, demote the last admin, or reset your own password there. Every action is written to `admin_log` (last 20 shown, never with a password).
- **Usage** (`/admin/usage`, admins): Claude calls, input and output tokens, fallbacks and failures by model and by person, for a date range (default last 7 days), from generate and regenerate events.
- **Account** (`/account`, everyone): email, full name, role, change password (at least 12 characters, confirmed twice).
- **Names:** the new-proposal form prefills "Salesperson name" from the profile's full name (else the email). People are shown as "Full name (email)". The proposals list has an **Owner** column for managers and admins.

**Forgot password** (`/forgot-password`, linked from the sign-in page) always shows the same message whatever the address, so it cannot be used to find out who has an account. The reset link opens `/auth/confirm`, which accepts only `type=recovery` and always continues to `/reset-password`; that page needs the recovery session, takes the new password twice (at least 12 characters), signs out and returns to sign-in with "Password updated. Sign in with your new password."

**Manual Supabase dashboard steps** (not done by the app; do them once):

1. **Authentication > Emails > SMTP Settings**: turn on custom SMTP and enter the same Mailtrap sandbox values the app uses (host, port, username, password, sender address). Without it, Supabase's built-in sender is heavily rate limited.
2. **Authentication > URL Configuration**: set **Site URL** to the app's address (same as `APP_BASE_URL`), and add `<APP_BASE_URL>/auth/confirm` to **Redirect URLs**.
3. **Authentication > Email Templates > Reset Password**: set the link to

   ```
   {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password
   ```

With the Mailtrap sandbox the reset email lands in the Mailtrap inbox, not the person's mailbox.
