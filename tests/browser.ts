import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { access, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { openDatabase } from "../src/lib/db/client";
import { migrate } from "../src/lib/db/schema";

async function prepareFixture(dir: string) {
  await access(".next/BUILD_ID");
  // Run next start outside the project so Next cannot load a developer's .env files.
  for (const name of [".next", "public", "node_modules"]) {
    await symlink(resolve(name), join(dir, name), "dir");
  }
  const local = {
    INTERACTION_DB: "local",
    LOCAL_DB_PATH: join(dir, "browser.db"),
    VISIT_HMAC_KEY: randomBytes(32).toString("hex"),
  };
  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
  Object.assign(process.env, local);

  const db = openDatabase();
  try {
    await migrate(db);
    await db.batch(Array.from({ length: 21 }, (_, i) => ({
      sql: "INSERT INTO guestbook_notes(id, request_id, author, message, created_at) VALUES (?, ?, ?, ?, ?)",
      args: [randomUUID(), randomUUID(), "Fixture", `Note ${i}`, new Date(Date.UTC(2024, 0, 1, 0, i)).toISOString()],
    })), "write");
  } finally {
    db.close();
  }
  return local;
}

function serverOrigin(server: ChildProcess) {
  // Let the OS allocate a free port atomically. Only accept the loopback URL.
  return new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Next did not report its local URL")), 30_000);
    server.once("error", reject);
    server.once("exit", (code) => {
      clearTimeout(timeout);
      reject(new Error(`Next exited during startup (${code})`));
    });
    let output = "";
    server.stdout?.on("data", (chunk) => {
      output += chunk;
      const origin = output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (origin) {
        clearTimeout(timeout);
        resolve(origin);
      }
    });
  });
}

async function stop(server: ChildProcess) {
  if (!server.pid || server.exitCode !== null || server.signalCode !== null) return;
  const exited = once(server, "exit");
  server.kill("SIGTERM");
  const timeout = setTimeout(() => server.kill("SIGKILL"), 5000);
  try {
    await exited;
  } finally {
    clearTimeout(timeout);
  }
}

const pages = [
  ["/", ".hero-left .role", "Full-Stack Developer", "全栈开发者"],
  ["/skills", ".skills-row", "Front-End", "前端"],
  ["/experience", ".exp-item", "Study Abroad", "留学"],
  ["/projects", ".proj-row", "Personal Webpage", "个人主页"],
  ["/lab", ".lab-col", "Visitor Wall", "访客留言墙"],
] as const;

async function staticPages(browser: Browser, baseURL: string) {
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false, reducedMotion: "reduce" });
  for (const lang of ["en", "zh"] as const) {
    if (lang === "zh") await page.context().addCookies([{ name: "lang", value: lang, url: baseURL }]);
    for (const [path, selector, en, zh] of pages) {
      const response = await page.goto(path);
      assert.equal(response?.status(), 200, path);
      assert.equal(new URL(page.url()).pathname, path);
      assert.equal(await page.locator("html").getAttribute("lang"), lang);
      const rows = page.locator(selector);
      assert((await rows.allTextContents()).join(" ").includes(lang === "zh" ? zh : en), `${lang} ${path}`);
      assert(await rows.evaluateAll((elements) => elements.every((el) =>
        el.getBoundingClientRect().height > 0 && getComputedStyle(el).opacity === "1"
      )), `Hidden static content at ${path}`);
    }
  }
  // Exercise the first row beyond the former eight-item CSS limit.
  await page.goto("/experience");
  const opacity = await page.locator(".reveal-stagger").evaluate((list) => {
    const row = list.firstElementChild!;
    while (list.children.length < 9) list.appendChild(row.cloneNode(true));
    list.classList.add("visible");
    return getComputedStyle(list.children[8]).opacity;
  });
  assert.equal(opacity, "1");
  await page.close();
  console.log("✓ All five pages render in both languages without JavaScript");
}

async function mobileNavigation(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?from=test");
  const firstVisit = page.locator(".visit-counter strong").filter({ hasText: /^1$/ });
  await firstVisit.waitFor();
  await page.clock.fastForward(21_000);
  await page.locator(".lang-switch-btn--mobile").click();
  await page.locator('html[lang="zh"]').waitFor();
  assert.equal(new URL(page.url()).search, "?from=test");
  assert.equal((await page.context().cookies()).find(({ name }) => name === "lang")?.value, "zh");
  await firstVisit.waitFor();
  await page.locator(".nav-hamburger").click();
  await page.locator('.nav-mobile-menu.visible a[href="/skills"]').click();
  await page.waitForURL("/skills");
  await page.locator(".skills-row-header").first().click();
  await page.locator(".skills-related-item").first().waitFor();
  assert.equal(await page.locator("html").getAttribute("lang"), "zh");
  assert.equal(await page.locator(".nav-mobile-menu.visible").count(), 0);
  await page.locator(".lang-switch-btn--mobile").click();
  await page.locator('html[lang="en"]').waitFor();
  assert.equal(new URL(page.url()).pathname, "/skills");
  console.log("✓ Mobile menu, language cookie and session visit count");
}

async function projectClaps(page: Page) {
  await page.setViewportSize({ width: 1280, height: 900 });
  const reads: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (request.method() === "GET" && pathname.startsWith("/api/projects")) reads.push(pathname);
  });
  await page.goto("/projects");
  const row = page.locator(".proj-row").first();
  const count = row.locator(".clap-count");
  await count.filter({ hasText: /^0$/ }).waitFor();
  const [result] = await Promise.all([
    page.waitForResponse((response) => response.url().endsWith("/clap") && response.request().method() === "POST"),
    row.locator(".clap-btn").click({ delay: 500 }),
  ]);
  assert(result.ok(), `Clap failed: ${result.status()}`);
  const { amount } = result.request().postDataJSON();
  assert(Number.isInteger(amount) && amount > 1 && amount <= 20);
  assert.equal((await result.json()).claps, amount);
  await row.locator('.clap-count[aria-busy="false"]').filter({ hasText: String(amount) }).waitFor();
  await page.clock.fastForward(21_000);
  assert.deepEqual(reads, ["/api/projects/claps"]);
  await page.reload();
  await count.filter({ hasText: new RegExp(`^${amount}$`) }).waitFor();
  assert.deepEqual(reads, ["/api/projects/claps", "/api/projects/claps"]);
  console.log("✓ Long press batches claps, persists counts and avoids polling");
}

async function guestbook(page: Page) {
  let reads = 0;
  page.on("request", (request) => {
    if (request.method() === "GET" && new URL(request.url()).pathname === "/api/guestbook") reads++;
  });
  await page.goto("/lab");
  const notes = page.locator(".guest-note .msg");
  const more = page.getByRole("button", { name: "Load more" });
  await more.waitFor();
  assert.equal(await notes.count(), 20);
  assert.equal(await notes.first().textContent(), "Note 20");
  await page.clock.fastForward(21_000);
  assert.equal(reads, 1);
  await more.click();
  await notes.nth(20).waitFor();
  assert.equal(await notes.last().textContent(), "Note 0");
  assert.equal(new Set(await notes.allTextContents()).size, 21);

  const message = "Posted from Chromium";
  await page.getByLabel("Name (optional)").fill("Test visitor");
  await page.getByLabel("Leave a message...").fill(message);
  await page.getByRole("button", { name: "Send" }).click();
  await notes.first().filter({ hasText: message }).waitFor();
  assert.equal(await notes.count(), 22);
  await page.reload();
  await more.waitFor();
  assert.equal(await notes.first().textContent(), message);
  assert.equal(await notes.filter({ hasText: message }).count(), 1);
  assert.equal(reads, 3);
  console.log("✓ Guestbook pagination and persisted submission");
}

async function unavailableInteractions(page: Page) {
  await page.route("**/api/**", (route) => route.fulfill({ status: 503, json: { error: "Unavailable" } }));
  for (const [path, endpoint] of [["/", "/api/visits"], ["/projects", "/api/projects/claps"], ["/lab", "/api/guestbook"]]) {
    const [response] = await Promise.all([
      page.waitForResponse((response) => new URL(response.url()).pathname === endpoint),
      page.goto(path),
    ]);
    assert.equal(response.status(), 503);
    if (path === "/") {
      assert.equal(await page.locator(".visit-counter strong").textContent(), "--");
      assert(await page.locator(".hero-left .role").isVisible());
    } else if (path === "/projects") {
      assert.equal(await page.locator(".proj-row").count(), 3);
      assert(await page.getByRole("heading", { name: "Personal Webpage" }).isVisible());
      assert.equal(await page.locator(".clap-count").first().textContent(), "—");
    } else {
      await page.getByRole("alert").filter({ hasText: "Could not load messages" }).waitFor();
      assert(await page.getByLabel("Leave a message...").isEditable());
    }
  }
  console.log("✓ Interaction failures leave portfolio content available");
}

async function run(browser: Browser, baseURL: string) {
  await staticPages(browser, baseURL);
  const page = await browser.newPage({ baseURL });
  const errors: string[] = [];
  const unnecessary: string[] = [];
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (["/api/status", "/api/skills", "/api/experiences", "/api/projects"].includes(pathname)) {
      unnecessary.push(pathname);
    }
  });
  await page.clock.install();
  await mobileNavigation(page);
  await page.goto("/experience");
  await page.locator(".exp-progress-thumb").waitFor({ state: "attached" });
  await page.locator(".exp-item").first().click();
  await page.locator(".exp-item.expanded").waitFor();
  await projectClaps(page);
  await guestbook(page);
  await unavailableInteractions(page);
  assert.deepEqual(unnecessary, []);
  assert.deepEqual(errors, []);
}

async function main() {
  const dir = await mkdtemp(join(tmpdir(), "portfolio-browser-"));
  try {
    const local = await prepareFixture(dir);
    const server = spawn(process.execPath, [
      resolve("node_modules/next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", "0",
    ], {
      cwd: dir,
      env: { ...local, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1" },
      stdio: ["ignore", "pipe", "inherit"],
    });
    try {
      const origin = await serverOrigin(server);
      const browser = await chromium.launch();
      try {
        await run(browser, origin);
      } finally {
        await browser.close();
      }
    } finally {
      await stop(server);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
