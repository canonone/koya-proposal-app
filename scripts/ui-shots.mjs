// One-off UI verification (NOT part of npm test). Usage: npm run build && npm start, then: node scripts/ui-shots.mjs
// Credentials come only from .env.e2e via dotenv and are never printed. Screenshots go to e2e-artifacts/ui/ (git-ignored).
import dotenv from "dotenv";
import { chromium } from "@playwright/test";
import fs from "node:fs";

dotenv.config({ path: ".env.e2e", quiet: true });
const BASE = process.env.SHOTS_BASE ?? "http://localhost:3000";
const OUT = "e2e-artifacts/ui";
fs.mkdirSync(OUT, { recursive: true });

const SALES = { email: process.env.E2E_SALES_EMAIL, password: process.env.E2E_SALES_PASSWORD };
const MANAGER = { email: process.env.E2E_APPROVER_EMAIL, password: process.env.E2E_APPROVER_PASSWORD };
const ADMIN = process.env.E2E_ADMIN_EMAIL && process.env.E2E_ADMIN_PASSWORD
  ? { email: process.env.E2E_ADMIN_EMAIL, password: process.env.E2E_ADMIN_PASSWORD } : null;
const SIZES = [["390x844", 390, 844], ["768x1024", 768, 1024], ["1440x900", 1440, 900]];

const report = [];
const browser = await chromium.launch();

async function signIn(page, who) {
  await page.goto(`${BASE}/login`);
  await page.fill('input[name="email"]', who.email);
  await page.fill('input[name="password"]', who.password);
  await Promise.all([page.waitForURL(/\/proposals/, { timeout: 60000 }), page.click('button[type="submit"]')]);
}

async function shot(page, name, size) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(400);
  const overflow = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  const wide = overflow.sw > overflow.cw + 1;
  report.push(`${wide ? "OVERFLOW" : "ok      "} ${size} ${name} (scrollWidth ${overflow.sw} > ${overflow.cw})`.replace(/ \(scrollWidth .*\)$/, wide ? ` (scrollWidth ${overflow.sw} vs ${overflow.cw})` : ""));
  await page.screenshot({ path: `${OUT}/${size}-${name}.png`, fullPage: true, caret: "initial" });
}

/** Finds a proposal (from the salesperson's list) with sections, and one with a client link. */
async function discover() {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await signIn(page, SALES);
  await page.goto(`${BASE}/proposals`);
  await page.waitForLoadState("networkidle");
  const hrefs = await page.$$eval('main:visible a[href^="/proposals/"]', (as) => [...new Set(as.map((a) => a.getAttribute("href")))].filter((h) => h && !h.endsWith("/new")));
  let withSections = null, withToken = null;
  for (const h of hrefs.slice(0, 25)) {
    await page.goto(`${BASE}${h}`);
    await page.waitForLoadState("networkidle");
    if (!withSections && (await page.locator('main:visible [id^="section-"]').count()) > 0) withSections = h;
    const link = await page.locator('main:visible a[href*="/p/"]').first().getAttribute("href").catch(() => null);
    if (!withToken && link) withToken = new URL(link, BASE).pathname;
    if (withSections && withToken) break;
  }
  await ctx.close();
  return { withSections, withToken, count: hrefs.length };
}

const found = await discover();
report.push(`found: ${found.count} proposals; with sections: ${found.withSections ? "yes" : "NO"}; with client link: ${found.withToken ? "yes" : "NO"}`);

for (const [size, width, height] of SIZES) {
  // signed out
  let ctx = await browser.newContext({ viewport: { width, height } });
  let page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  await shot(page, "login", size);
  await page.goto(`${BASE}/forgot-password`);
  await shot(page, "forgot-password", size);
  if (found.withToken) {
    await page.goto(`${BASE}${found.withToken}`);
    await shot(page, "client-page", size);
  }
  await ctx.close();

  // salesperson
  ctx = await browser.newContext({ viewport: { width, height } });
  page = await ctx.newPage();
  await signIn(page, SALES);
  await shot(page, "proposals-list", size);
  if (width < 1024) {
    await page.getByRole("button", { name: "Open menu" }).click();
    await shot(page, "mobile-drawer", size);
    await page.keyboard.press("Escape");
  }
  await page.goto(`${BASE}/proposals/new`);
  await shot(page, "new-proposal", size);
  if (found.withSections) {
    await page.goto(`${BASE}${found.withSections}`);
    await shot(page, "proposal-detail", size);
  }
  await ctx.close();

  // manager
  ctx = await browser.newContext({ viewport: { width, height } });
  page = await ctx.newPage();
  await signIn(page, MANAGER);
  await page.goto(`${BASE}/approvals`);
  await shot(page, "approvals-queue", size);
  const review = await page.locator('main:visible a[href^="/approvals/"]').first().getAttribute("href").catch(() => null);
  if (review) { await page.goto(`${BASE}${review}`); await shot(page, "approval-review", size); }
  else if (size === SIZES[0][0]) report.push("no pending proposal: approval review page not captured");
  await ctx.close();

  // admin
  if (ADMIN) {
    ctx = await browser.newContext({ viewport: { width, height } });
    page = await ctx.newPage();
    await signIn(page, ADMIN);
    for (const [path, name] of [["/log", "log"], ["/admin/usage", "usage"], ["/admin/users", "users"], ["/account", "account"]]) {
      await page.goto(`${BASE}${path}`);
      await shot(page, name, size);
    }
    await ctx.close();
  }
}
if (!ADMIN) report.push("no E2E_ADMIN_EMAIL: log, usage, users not captured");
await browser.close();
console.log(report.join("\n"));
