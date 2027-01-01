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
4. Create the two users under **Authentication > Users** (public sign-ups should be off). New users get the `salesperson` role; promote the approver in the SQL editor:
   `update public.profiles set role = 'approver' where email = '<approver email>';`

## Step 2: intake and supporting material

- `/proposals` lists proposals (salesperson: own, approver: all, enforced by row-level security). `/proposals/new` is the intake form (salespeople only). `/proposals/[id]` shows the intake, materials and status.
- Supporting material: pasted text, or `.txt`, `.md`, `.pdf` files (max 5 MB each, 3 files per proposal), checked on the server. PDF text is extracted with `unpdf` (no native binaries). Scanned or corrupt PDFs are rejected with a message. Originals go to the private `proposal-materials` bucket.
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

Approvers, non-owners, and proposals in `pending_approval`, `sending`, `sent` or `send_failed` are refused on the server. Changing an `approved` proposal returns it to `draft` and clears `approved_by`, `approved_at` and `approval_comment`.

Tests: `npm test` (Claude mocked; an in-memory store mimics the SQL locking).

## Step 5: submit, approve, request changes

No new migration. Everything uses the tables from `0001`.

- **Submit** (owner, `draft` or `changes_requested`): the button is on `/proposals/[id]`. It needs all six sections and is refused while any `[TO CONFIRM: <intake field>]` gap is open or any unsupported number is not dismissed. A dismissed number counts as resolved (the reason is optional). `other_placeholder` notes never block. The refusal lists each blocker with its section. On success the status becomes `pending_approval`, `approval_round` goes up by 1, and a `submit` event stores the version number of each section. The proposal is then read-only with a "Waiting for approval" banner.
- **Approvals** (approver only): `/approvals` is the queue (client, company, salesperson, submitted time). The nav shows an "Approvals" link with the pending count. `/approvals/[id]` is a read-only review with two forms: **Approve** (optional comment) and **Request changes** (comment required).
- **Rules, enforced on the server:** only an approver can decide; an approver cannot decide on a proposal they created; the status must be `pending_approval`. Approve and request changes each use one conditional update (`where status = 'pending_approval'`), so two clicks or two approvers cannot both act. The loser sees "This proposal was already handled."
- **Request changes** sets `changes_requested` and stores the comment. The owner sees "Changes requested by <email>: <comment>" and can edit again with the step 4 rules. Approving sets `approved_by`, `approved_at` and `approval_comment`; the owner sees "Approved by <email> on <date>". Editing an approved proposal (step 4) returns it to `draft`, clears those fields and removes the banner.
- **Failures:** every failure writes a `failure` event with the step name and the real message. A blocked submit and a real error (for example a database error) also set `last_error`. Refused roles and lost races are logged but do not set `last_error`.
- Tests: `npm test` (mocked; an in-memory store mimics the conditional update).

## Step 6: client page, print-to-PDF, email, double-send guard

**Run `supabase/migrations/0003_send_guard.sql` first** (after review, in the Supabase SQL editor). It lets `send_attempts.outcome` be `pending` and adds a unique index that allows only one successful attempt per idempotency key. Until it runs, Send fails safely: the attempt cannot be recorded, so no email is sent.

Environment variables (names only, see `.env.example`): `EMAIL_PROVIDER` (`mailtrap` or `resend`), `EMAIL_FROM`, `APP_BASE_URL`, and for Mailtrap `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, or for Resend `RESEND_API_KEY`. Restart the dev server after changing them.

- **Client page** `/p/<share_token>`: public, no sign-in, not indexed. It is available only when the status is `approved`, `sending`, `sent` or `send_failed`; any other status or an unknown token shows "This proposal is not available". It shows the six sections at the versions recorded in the `approve` event (not the newest), "Proposal for <company>", "Prepared by <salesperson>, Koya Talent", the approval date and a **Print / Save as PDF** button (A4, button and navigation hidden when printing). It never shows gaps, warnings, dismissals, comments, materials or other intake fields. If it cannot be rendered, the client sees a plain error, a `document` failure event is written, and the salesperson sees the error on the proposal page.
- **Send** (owner only; status `approved` or `send_failed`): 1) the current version of every section must equal the approved versions; 2) one conditional update claims the send (`approved` or `send_failed`, or a `sending` claim older than 5 minutes); 3) a `send_attempts` row is written as `pending` with the key `<proposal_id>-<approval_round>`, a `document` event says the page is ready, the email is sent, and the row becomes `success` (with the provider message id) or `failure` (with the real error). Success sets `sent`; failure sets `send_failed`, `last_error` and a **Retry** button that reuses the same key. If a success already exists for the key, Retry finishes the status without sending again.
- **Mailtrap** is a sandbox: the email is captured in the Mailtrap inbox and is not delivered to the client. The sent banner says so. The Resend provider is implemented but not tested live.
- If an event cannot be written, the error goes to the server log (one JSON line) and the page shows it ("The action succeeded but could not be logged: ...").
- Tests: `npm test` (email and Claude mocked; no real email is ever sent).
