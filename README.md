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
