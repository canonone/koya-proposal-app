import { test, expect, type Browser, type Page, type BrowserContext } from "@playwright/test";
import fs from "node:fs";

const SALES = { email: process.env.E2E_SALES_EMAIL!, password: process.env.E2E_SALES_PASSWORD! };
const APPROVER = { email: process.env.E2E_APPROVER_EMAIL!, password: process.env.E2E_APPROVER_PASSWORD! };
const ART = "e2e-artifacts";
const DEV_LOG = ".next/dev/logs/next-development.log";

const RUN = new Date().toISOString().slice(11, 19).replace(/:/g, "");
const CLIENT = `E2E Test Client ${RUN}`;
const COMPANY = `E2E Test Co ${RUN}`;

const consoleProblems: string[] = [];
let devLogStart = 0;

// ---------- helpers ----------
function track(page: Page, label: string) {
  page.on("console", (m) => {
    if (m.type() === "error") consoleProblems.push(`[${label}] console.error: ${m.text().slice(0, 300)}`);
  });
  page.on("pageerror", (e) => consoleProblems.push(`[${label}] pageerror: ${e.message.slice(0, 300)}`));
}

async function shot(page: Page, name: string) {
  // Never show a password: clear any password field first (it only ever holds masked dots anyway).
  await page.evaluate(() =>
    document.querySelectorAll<HTMLInputElement>('input[type="password"]').forEach((i) => (i.value = "")),
  );
  // caret: "initial" stops Playwright injecting inline styles, which can cause hydration warnings.
  await page.screenshot({ path: `${ART}/${name}.png`, fullPage: true, caret: "initial" });
}

// Cache Components keeps previously visited routes in the DOM, hidden. Only the visible <main> counts.
async function mainOf(page: Page) {
  const m = page.locator("main:visible");
  await expect(m).toHaveCount(1);
  return m;
}

async function signIn(page: Page, who: { email: string; password: string }) {
  await page.goto("/login");
  await page.fill('input[name="email"]', who.email);
  await page.fill('input[name="password"]', who.password);
  await page.click('button[type="submit"]');
  await page.waitForURL("**/proposals");
}

async function newContext(browser: Browser, label: string): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  track(page, label);
  return { ctx, page };
}

type Fields = Partial<Record<string, string>>;
const COMPLETE: Fields = {
  client_name: CLIENT,
  client_email: "e2e.client@example.com",
  company_name: COMPANY,
  date_of_call: "2026-05-01",
  client_needs_summary: "E2E Test: needs a new website.",
  project_scope: "E2E Test: five page marketing site.",
  goals_and_objectives: "E2E Test: more leads.",
  recommended_services: "E2E Test: design and build.",
  proposed_timeline: "E2E Test: six weeks.",
  estimated_pricing: "E2E Test: 5000 USD.",
};

async function fillIntake(page: Page, f: Fields) {
  for (const [k, v] of Object.entries(f)) {
    const loc = page.locator(`[name="${k}"]`);
    await loc.fill(v ?? "");
  }
}

function pdfBuffer(text: string): Buffer {
  const objs = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 100]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
    "",
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
  ];
  const stream = `BT /F1 12 Tf 10 50 Td (${text}) Tj ET`;
  objs[3] = `<</Length ${stream.length}>>\nstream\n${stream}\nendstream`;
  let pdf = "%PDF-1.4\n";
  const off: number[] = [];
  objs.forEach((o, i) => { off.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = pdf.length;
  pdf += `xref\n0 6\n0000000000 65535 f \n${off.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
  return Buffer.from(pdf);
}

const file = (name: string, mimeType: string, buffer: Buffer) => ({ name, mimeType, buffer });

let proposalUrl = ""; // case 3 proposal
let materialsUrl = ""; // case 6 proposal (has 3 files)

test.beforeAll(() => {
  fs.mkdirSync(ART, { recursive: true });
  devLogStart = fs.existsSync(DEV_LOG) ? fs.statSync(DEV_LOG).size : 0;
});

test.describe.configure({ mode: "serial" });

// ---------- 1 ----------
test("1. signed-out redirect and wrong password", async ({ browser }) => {
  const { ctx, page } = await newContext(browser, "case1");
  await page.goto("/proposals");
  await expect(page).toHaveURL(/\/login$/);
  await shot(page, "01a-redirect-to-login");

  await page.fill('input[name="email"]', SALES.email);
  await page.fill('input[name="password"]', "definitely-wrong-password-123");
  await page.click('button[type="submit"]');
  await expect(page.getByText(/Sign-in failed/)).toContainText(/incorrect email or password/i);
  await expect(page).toHaveURL(/\/login$/);
  await shot(page, "01b-wrong-password");
  await ctx.close();
});

// ---------- 2 ----------
test("2. roles shown and sign out works", async ({ browser }) => {
  for (const [who, role, n] of [[SALES, "salesperson", "a"], [APPROVER, "manager", "b"]] as const) {
    const { ctx, page } = await newContext(browser, `case2-${role}`);
    await signIn(page, who);
    // The signed-in user's email and role badge live in the sidebar user card (the shell), not in the page body.
    const card = page.locator("aside[data-app-shell]:visible");
    await expect(card).toContainText(who.email);
    await expect(card).toContainText(role === "manager" ? "Manager" : "Salesperson");
    await shot(page, `02${n}-role-${role}`);
    // Sign out sits bottom-left in the sidebar, where `next dev` draws its indicator badge, which then swallows real
    // clicks. Dispatching the click event still submits the form, and works the same on a production build.
    await page.getByRole("button", { name: "Sign out" }).dispatchEvent("click");
    await expect(page).toHaveURL(/\/login$/);
    await page.goto("/proposals");
    await expect(page).toHaveURL(/\/login$/);
    if (n === "b") await shot(page, "02c-signed-out");
    await ctx.close();
  }
});

// ---------- 3 ----------
test("3. intake happy path lands on detail page as draft", async ({ browser }) => {
  const { ctx, page } = await newContext(browser, "case3");
  await signIn(page, SALES);
  await page.getByRole("link", { name: "New proposal" }).click();
  await expect(page).toHaveURL(/\/proposals\/new$/);
  await expect(page.locator('[name="salesperson_name"]')).not.toHaveValue(""); // prefilled
  await fillIntake(page, COMPLETE);
  await page.getByRole("button", { name: "Save proposal" }).click();
  await page.waitForURL(/\/proposals\/[0-9a-f-]{36}/);
  proposalUrl = page.url().split("?")[0];
  await expect(page.getByRole("heading", { name: COMPANY })).toBeVisible();
  await expect((await mainOf(page))).toContainText("Draft");
  await expect((await mainOf(page))).toContainText(CLIENT);
  await expect(page.getByText("Not provided")).toHaveCount(0);
  await shot(page, "03-happy-path-detail");
  await ctx.close();
});

// ---------- 4 ----------
test("4. required-field errors keep typed values", async ({ browser }) => {
  const { ctx, page } = await newContext(browser, "case4");
  await signIn(page, SALES);
  await page.goto("/proposals/new");
  // "a@b" passes the browser's own email check but fails ours (no domain suffix).
  await fillIntake(page, { ...COMPLETE, client_name: "", client_email: "a@b", project_scope: "" });
  await page.getByRole("button", { name: "Save proposal" }).click();
  await expect(page.getByText("Client name is required.")).toBeVisible();
  await expect(page.getByText(/Enter a valid email address/)).toBeVisible();
  await expect(page.getByText("Project scope is required.")).toBeVisible();
  await expect(page.locator('[name="company_name"]')).toHaveValue(COMPANY);
  await expect(page.locator('[name="client_email"]')).toHaveValue("a@b");
  await expect(page.locator('[name="client_needs_summary"]')).toHaveValue(COMPLETE.client_needs_summary!);
  await expect(page).toHaveURL(/\/proposals\/new$/);
  await shot(page, "04-required-errors");
  await ctx.close();
});

// ---------- 5 ----------
test("5. optional blanks save and show the Missing notice", async ({ browser }) => {
  const { ctx, page } = await newContext(browser, "case5");
  await signIn(page, SALES);
  await page.goto("/proposals/new");
  await fillIntake(page, { ...COMPLETE, client_name: `${CLIENT} B`, company_name: `${COMPANY} B`, estimated_pricing: "", proposed_timeline: "" });
  await page.getByRole("button", { name: "Save proposal" }).click();
  await page.waitForURL(/\/proposals\/[0-9a-f-]{36}/);
  await expect((await mainOf(page))).toContainText("Draft");
  await expect(page.getByText("Not provided")).toHaveCount(2);
  await shot(page, "05a-optional-blank-saved");

  // The notice is shown on the form itself when the save is blocked by another error.
  await page.goto("/proposals/new");
  await fillIntake(page, { ...COMPLETE, client_name: "", estimated_pricing: "", proposed_timeline: "" });
  await page.getByRole("button", { name: "Save proposal" }).click();
  await expect(page.getByText(/Missing: .*Proposed timeline.*Estimated pricing.*\[TO CONFIRM\]/)).toBeVisible();
  await shot(page, "05b-missing-notice");
  await ctx.close();
});

// ---------- 6 ----------
test("6. pasted text, txt, md and text PDF each appear with a preview", async ({ browser }) => {
  const { ctx, page } = await newContext(browser, "case6");
  await signIn(page, SALES);
  await page.goto("/proposals/new");
  await fillIntake(page, { ...COMPLETE, client_name: `${CLIENT} C`, company_name: `${COMPANY} C` });
  await page.fill('[name="pasted_text"]', "E2E Test pasted note: client wants weekly reports.");
  await page.setInputFiles('input[name="files"]', [
    file("e2e-notes.txt", "text/plain", Buffer.from("E2E Test txt content: budget is flexible.")),
    file("e2e-notes.md", "text/markdown", Buffer.from("# E2E Test md\nContent: launch in spring.")),
    file("e2e-call.pdf", "application/pdf", pdfBuffer("E2E Test pdf content: needs SSO login")),
  ]);
  await page.getByRole("button", { name: "Save proposal" }).click();
  await page.waitForURL(/\/proposals\/[0-9a-f-]{36}/);
  materialsUrl = page.url().split("?")[0];
  const main = await mainOf(page);
  await expect(main).toContainText("Pasted text");
  await expect(main).toContainText("E2E Test pasted note");
  await expect(main).toContainText("e2e-notes.txt");
  await expect(main).toContainText("E2E Test txt content");
  await expect(main).toContainText("e2e-notes.md");
  await expect(main).toContainText("Content: launch in spring");
  await expect(main).toContainText("e2e-call.pdf");
  await expect(main).toContainText("E2E Test pdf content: needs SSO login");
  await expect(page.locator("main:visible [role=status]")).toHaveCount(0); // no rejection notice
  await shot(page, "06-materials-with-previews");
  await ctx.close();
});

// ---------- 7 ----------
test("7. invalid materials are rejected with clear messages", async ({ browser }) => {
  const { ctx, page } = await newContext(browser, "case7");
  await signIn(page, SALES);

  // A fresh proposal with 0 files so .docx / oversize / corrupt are judged on their own.
  await page.goto("/proposals/new");
  await fillIntake(page, { ...COMPLETE, client_name: `${CLIENT} D`, company_name: `${COMPANY} D` });
  await page.getByRole("button", { name: "Save proposal" }).click();
  await page.waitForURL(/\/proposals\/[0-9a-f-]{36}/);
  const freshUrl = page.url().split("?")[0];

  const add = async (url: string, f: ReturnType<typeof file>) => {
    await page.goto(url);
    await page.setInputFiles('input[name="files"]', f);
    await page.getByRole("button", { name: "Add material" }).click();
    await page.waitForURL(/notice=/);
    return page.locator("main:visible [role=status]");
  };

  let status = await add(freshUrl, file("e2e-doc.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", Buffer.from("PK fake docx")));
  await expect(status).toContainText(/e2e-doc\.docx[\s\S]*not allowed/);
  await shot(page, "07a-docx-rejected");

  status = await add(freshUrl, file("e2e-big.txt", "text/plain", Buffer.alloc(5 * 1024 * 1024 + 1, "a")));
  await expect(status).toContainText(/(too large[\s\S]*4 MB|limited to about 4 MB per submit)/);
  await shot(page, "07b-oversize-rejected");

  status = await add(freshUrl, file("e2e-corrupt.pdf", "application/pdf", Buffer.from("this is not really a pdf file at all")));
  await expect(status).toContainText(/e2e-corrupt\.pdf[\s\S]*could not be read/);
  await shot(page, "07c-corrupt-pdf-rejected");

  // Nothing rejected was stored.
  await page.goto(freshUrl);
  await expect(page.getByText("No supporting material yet.")).toBeVisible();

  // Fourth file: the case 6 proposal already has 3 files.
  status = await add(materialsUrl, file("e2e-fourth.txt", "text/plain", Buffer.from("E2E Test fourth file")));
  await expect(status).toContainText(/at most 3 files/);
  await shot(page, "07d-fourth-file-rejected");
  await page.goto(materialsUrl);
  await expect((await mainOf(page))).not.toContainText("e2e-fourth.txt");
  await ctx.close();
});

// ---------- 8 ----------
test("8. manager sees and opens the proposal; unknown id shows not-found", async ({ browser }) => {
  const { ctx, page } = await newContext(browser, "case8");
  await signIn(page, APPROVER);
  await expect(page.getByRole("link", { name: CLIENT, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "New proposal" })).toHaveCount(0);
  await shot(page, "08a-manager-list");
  await page.getByRole("link", { name: CLIENT, exact: true }).click();
  await expect(page).toHaveURL(proposalUrl);
  await expect(page.getByRole("heading", { name: COMPANY, exact: true })).toBeVisible();
  await shot(page, "08b-manager-detail");

  await page.goto("/proposals/3f2b8c1e-9d4a-4e6b-8a77-0c5d1e2f3a4b");
  await expect(page.getByRole("heading", { name: "Proposal not found" })).toBeVisible();
  await shot(page, "08c-not-found");
  await page.goto("/proposals/not-a-uuid");
  await expect(page.getByRole("heading", { name: "Proposal not found" })).toBeVisible();
  await ctx.close();
});

// ---------- 9 ----------
test("9. reloads produce no console errors or dev overlay issues", async ({ browser }) => {
  const { ctx, page } = await newContext(browser, "case9");
  const overlay: string[] = [];
  await signIn(page, SALES);
  for (const url of ["/proposals", "/proposals/new", proposalUrl, materialsUrl]) {
    await page.goto(url);
    await page.reload();
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1500); // let the dev overlay settle
    const state = await page.evaluate(() => {
      const r = document.querySelector("nextjs-portal")?.shadowRoot;
      const badge = r?.querySelector("[data-next-badge]");
      return {
        hasBadge: !!badge,
        error: badge?.getAttribute("data-error") === "true",
        dialog: !!r?.querySelector("[data-nextjs-dialog]"),
      };
    });
    if (state.error || state.dialog) overlay.push(`${new URL(page.url()).pathname}: error badge/dialog shown`);
    if (!state.hasBadge) overlay.push(`${new URL(page.url()).pathname}: dev indicator not found (check not reliable)`);
  }
  await shot(page, "09-after-reloads");

  // Server-side errors written to the dev log during this run.
  let serverErrors: string[] = [];
  if (fs.existsSync(DEV_LOG)) {
    const buf = fs.readFileSync(DEV_LOG).subarray(devLogStart).toString("utf8");
    serverErrors = buf.split("\n").filter((l) => l.includes('"level":"ERROR"')).map((l) => {
      try { return String(JSON.parse(l).message).split("\n")[0].slice(0, 200); } catch { return l.slice(0, 200); }
    });
  }
  console.log("Console problems:", consoleProblems.length ? "\n" + [...new Set(consoleProblems)].join("\n") : "none");
  console.log("Overlay issues:", overlay.length ? "\n" + overlay.join("\n") : "none");
  console.log("Dev-log ERROR lines:", serverErrors.length ? "\n" + [...new Set(serverErrors)].join("\n") : "none");
  expect(consoleProblems, "browser console errors").toEqual([]);
  expect(overlay, "dev overlay issues").toEqual([]);
  expect(serverErrors, "server errors in dev log").toEqual([]);
  await ctx.close();
});

// ---------- regression: pasted text and no file ----------
test("10. pasted text with no file chosen saves with no notice banner", async ({ browser }) => {
  const { ctx, page } = await newContext(browser, "case10");
  await signIn(page, SALES);
  await page.goto("/proposals/new");
  await fillIntake(page, { ...COMPLETE, client_name: `${CLIENT} E`, company_name: `${COMPANY} E` });
  await page.fill('[name="pasted_text"]', "E2E Test pasted only: no file chosen.");
  await page.getByRole("button", { name: "Save proposal" }).click();
  await page.waitForURL(/\/proposals\/[0-9a-f-]{36}/);
  const main = await mainOf(page);
  await expect(main).toContainText("E2E Test pasted only: no file chosen.");
  await expect(page.locator("main:visible [role=status]")).toHaveCount(0); // no notice banner
  expect(page.url()).not.toContain("notice=");
  await shot(page, "10-pasted-only-no-notice");

  // Same through the "Add material" form on the detail page.
  await page.locator('main:visible textarea[name="pasted_text"]').fill("E2E Test second pasted note.");
  await page.locator("main:visible").getByRole("button", { name: "Add material" }).click();
  await page.waitForURL(/notice=/);
  const notice = page.locator("main:visible [role=status]");
  await expect(notice).toContainText("Added 1 item");
  await expect(notice).not.toContainText("not allowed");
  await ctx.close();
});
