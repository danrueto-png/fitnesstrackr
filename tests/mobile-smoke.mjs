import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createCipheriv, randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir } from "node:fs/promises";
import { once } from "node:events";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { chromium, webkit, devices } from "playwright";

// Synthetic, ephemeral database only. Never connects to deployment health data.
const db = await PGlite.create();
const database = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 0, maxConnections: 16 });
await database.start();
const origin = "http://localhost:3087";
const code = randomBytes(24).toString("hex");
const password = randomBytes(24).toString("hex");
const integrationKey = randomBytes(32);
const email = "mobile-review@example.test";
const env = { ...process.env, FITNESS_BACKGROUND_WORKER: "false", FITNESS_INTEGRATION_KEY: integrationKey.toString("hex"), GOOGLE_HEALTH_CLIENT_ID: "synthetic", GOOGLE_HEALTH_CLIENT_SECRET: "synthetic", HOSTNAME: "127.0.0.1", PORT: "3087", SIGNUP_MODE: "closed",
  FITNESS_MCP_ENABLED: "false", SETUP_CODE: code, BETTER_AUTH_URL: origin,
  BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
  DATABASE_URL: `postgresql://postgres:postgres@${database.getServerConn()}/postgres` };
let app;
let browser;
const screenshotDir = process.env.UI_SCREENSHOT_DIR;
const macChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const systemChromium = existsSync("/usr/bin/chromium")
  ? "/usr/bin/chromium"
  : existsSync(macChrome)
    ? macChrome
    : undefined;

try {
  const migration = spawn(process.execPath, ["scripts/migrate.mjs"], { env, stdio: "inherit" });
  assert.equal((await once(migration, "exit"))[0], 0);
  await cp("public", ".next/standalone/public", { recursive: true });
  await cp(".next/static", ".next/standalone/.next/static", { recursive: true });
  app = spawn(process.execPath, [".next/standalone/server.js"], { env, stdio: "inherit" });
  for (let i = 0; i < 50; i++) {
    if ((await fetch(origin).catch(() => null))?.ok) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  const owner = await fetch(`${origin}/api/auth/sign-up/email`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: origin, "X-Setup-Code": code },
    body: JSON.stringify({ name: "Synthetic UI test", email, password }),
  });
  assert.equal(owner.status, 200);
  const ownerId = (await owner.json()).user.id;
  for (const [name, brand, isFavourite] of [
    ["Ready Baked Jacket Potatoes", "McCain", true],
    ["Jacket Potatoes", "Iceland", false],
    ["Eggs, chicken, whole, raw", "UK CoFID", true],
  ]) {
    await db.query("INSERT INTO saved_food(id,user_id,name,brand,calories,protein_g,is_favourite,source_name,source_id,details) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)",
      [randomUUID(), ownerId, name, brand === "UK CoFID" ? "" : brand, brand === "UK CoFID" ? 131 : 90, brand === "UK CoFID" ? 12.6 : 2.7, isFavourite,
        brand === "UK CoFID" ? "UK CoFID" : "Synthetic packet label",
        brand === "UK CoFID" ? "cofid:12-937" : null,
        JSON.stringify(brand === "UK CoFID" ? { provenance: "reference" } : { preparation: "frozen", provenance: "packet_label" })]);
  }
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", integrationKey, iv);
  cipher.setAAD(Buffer.from(ownerId));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify({ accessToken: "synthetic", refreshToken: "synthetic", expiresAt: Date.now() + 3600000, scopes: ["https://www.googleapis.com/auth/googlehealth.nutrition.writeonly"] })), cipher.final()]);
  await db.query("INSERT INTO health_integration(user_id,provider,account_label,credential) VALUES ($1,'google','synthetic@example.test',$2)", [ownerId, Buffer.concat([iv,cipher.getAuthTag(),encrypted]).toString("base64url")]);

  // Synthetic imported strength sessions unlock the actual anatomy component without remote credentials.
  for (const daysAgo of [1, 3, 5]) {
    const day = new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10);
    const id = `anatomy-${daysAgo}`;
    await db.query("INSERT INTO hevy_workout(user_id,hevy_id,day,title,start_time,end_time,duration_seconds) VALUES($1,$2,$3,'Synthetic bench session',$4,$5,3600)", [ownerId, id, day, `${day}T10:00:00Z`, `${day}T11:00:00Z`]);
    await db.query("INSERT INTO hevy_set(id,user_id,hevy_id,exercise_index,exercise_title,set_index,set_type,weight_kg,reps,rpe) VALUES($1,$2,$3,0,'Bench Press',0,'normal',60,5,8)", [`set-${id}`, ownerId, id]);
  }

  for (const [name, preferredEngine, device] of [["iphone", webkit, devices["iPhone 15"]], ["desktop", chromium, { viewport: { width: 1280, height: 900 } }]]) {
    if (process.env.UI_ENGINE && process.env.UI_ENGINE !== name) continue;
    const useFallbackChromium = !existsSync(preferredEngine.executablePath()) && Boolean(systemChromium);
    const engine = useFallbackChromium ? chromium : preferredEngine;
    const contextDevice = useFallbackChromium ? { ...device, defaultBrowserType: undefined } : device;
    browser = await engine.launch(engine === chromium
      ? { ...(useFallbackChromium ? { executablePath: systemChromium } : { channel: "chromium" }), args: ["--disable-gpu", "--disable-renderer-backgrounding"] }
      : {});
    const context = await browser.newContext({ ...contextDevice, serviceWorkers: "block", reducedMotion: "reduce" });
    assert.ok((await context.request.post(`${origin}/api/auth/sign-in/email`, { headers: { Origin: origin }, data: { email, password } })).ok());
    const page = await context.newPage();
    await page.route(/\/api\/foods\?.*products=1/, (route) => route.fulfill({ status: 503 }));
    const requestedDiaryDays = [];
    const loadedStrainDays = new Set();
    const loadedDiaryDays = new Set();
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname === "/api/nutrition" && url.searchParams.has("day")) {
        requestedDiaryDays.push(url.searchParams.get("day"));
      }
    });
    page.on("response", (response) => {
      const url = new URL(response.url());
      if (response.ok() && url.pathname === "/api/nutrition" && url.searchParams.has("day")) {
        loadedDiaryDays.add(url.searchParams.get("day"));
      }
      if (response.ok() && url.pathname === "/api/strain" && url.searchParams.has("day")) {
        loadedStrainDays.add(url.searchParams.get("day"));
      }
    });
    const bootstrapped = page.waitForResponse((response) => response.url().endsWith("/api/bootstrap") && response.ok());
    await page.goto(origin);
    const { calendarToday } = await (await bootstrapped).json();
    const pastWeek = Array.from({ length: 7 }, (_, i) => {
      const date = new Date(calendarToday + "T00:00:00Z");
      date.setUTCDate(date.getUTCDate() - i - 1);
      return date.toISOString().slice(0, 10);
    });
    if (!loadedDiaryDays.has(pastWeek.at(-1))) {
      const oldestDiary = await page.waitForResponse((response) =>
        response.url().endsWith(`/api/nutrition?day=${pastWeek.at(-1)}`) && response.ok());
      await oldestDiary.finished();
    }
    assert.ok(pastWeek.every((day) => requestedDiaryDays.includes(day)));
    assert.equal(loadedStrainDays.has(pastWeek.at(-1)), false, "Unopened dates should not trigger a Strain calculation");
    const prefetchCounts = requestedDiaryDays.length;
    const prevDayBtn = page.getByRole("button", { name: "Previous day", exact: true });
    const nextDayBtn = page.getByRole("button", { name: "Next day", exact: true });
    await prevDayBtn.waitFor();
    assert.equal(await nextDayBtn.isDisabled(), true);
    await page.locator(".home-swipe-stage").waitFor();
    await page.getByText("Calorie Intake", { exact: true }).waitFor();
    await page.getByRole("progressbar").first().waitFor();

    const homeText = await page.locator("main").innerText();
    for (const forbidden of [
      "Sleep",
      "Steps",
      "Active burn",
      "Apple Health",
      "Waiting for sleep",
      "Start today",
      "Holding yesterday",
      "Finish day",
      "Day complete",
      "7-Day Net Balance",
      "30-Day Net Balance",
    ]) {
      assert.equal(homeText.includes(forbidden), false, `Home must hide "${forbidden}" in manual mode`);
    }

    const swipeHome = async (direction) => {
      const box = await page.locator(".home-swipe-stage").boundingBox();
      assert.ok(box, "Home swipe stage should be visible");
      const y = box.y + 36;
      const startX = direction === "left" ? box.x + box.width * 0.72 : box.x + box.width * 0.28;
      const endX = direction === "left" ? box.x + box.width * 0.22 : box.x + box.width * 0.78;
      await page.mouse.move(startX, y);
      await page.mouse.down();
      await page.mouse.move(endX, y, { steps: 6 });
      await page.mouse.up();
    };

    await prevDayBtn.click();
    assert.equal((await page.locator("h1").innerText()).trim(), "Yesterday");
    assert.equal(await nextDayBtn.isDisabled(), false);
    await nextDayBtn.click();
    assert.equal((await page.locator("h1").innerText()).trim(), "Today");
    assert.equal(await nextDayBtn.isDisabled(), true);
    await swipeHome("right");
    await page.getByRole("heading", { name: "Yesterday", exact: true }).waitFor();
    await swipeHome("left");
    await page.getByRole("heading", { name: "Today", exact: true }).waitFor();
    await swipeHome("left");
    assert.equal((await page.locator("h1").innerText()).trim(), "Today");
    assert.equal(requestedDiaryDays.length, prefetchCounts, "Fresh dates should not fetch nutrition again");
    assert.equal(await page.locator(".cache-status").count(), 0, "Warm navigation should not show a refresh banner");

    // Hold the server data response until the grid has painted.
    let releaseCalendar;
    const calendarGate = new Promise((resolve) => { releaseCalendar = resolve; });
    const calendarURL = /\/api\/strain\?mode=calendar&from=/;
    await page.route(calendarURL, async (route) => {
      await calendarGate;
      await route.continue();
    });
    const monthResponse = page.waitForResponse((response) => calendarURL.test(response.url()) && response.ok());
    await page.getByRole("button", { name: "Open consistency calendar" }).click();
    const calendar = page.getByRole("dialog", { name: "Consistency Calendar" });
    await calendar.locator(".cal-grid button").first().waitFor();
    assert.equal(await calendar.locator(".cal-grid").getAttribute("aria-busy"), "true");
    releaseCalendar();
    const { days } = await (await monthResponse).json();
    assert.ok(days.some((day) => day.day === calendarToday && Array.isArray(day.activities)));
    await calendar.getByRole("button", { name: "Close calendar" }).click();
    await page.unroute(calendarURL);

    const nav = page.getByRole("navigation");
    const fab = page.getByRole("button", { name: "Quick log", exact: true });
    assert.equal(await nav.evaluate((node) => getComputedStyle(node).position), "fixed");
    const fabBox = await fab.boundingBox(); const navBox = await nav.boundingBox();
    assert.ok(fabBox && navBox && fabBox.x >= navBox.x && fabBox.x + fabBox.width <= navBox.x + navBox.width + 2);
    assert.ok(fabBox.y >= navBox.y - 2 && fabBox.y + fabBox.height <= navBox.y + navBox.height + 2);
    await fab.click();
    await page.getByRole("button", { name: "Search food", exact: true }).waitFor();
    await page.getByRole("button", { name: "Recent foods", exact: true }).waitFor();
    await page.getByRole("button", { name: "Scan food", exact: true }).waitFor();
    await page.getByRole("button", { name: "Body", exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: /AI assistant|Connect AI|Workout/i }).count(), 0, "Quick Log must omit AI and Workout buttons");
    await page.getByRole("button", { name: "Search food", exact: true }).click();
    const modal = page.getByRole("dialog");
    await modal.waitFor();
    assert.equal(await modal.locator(".meal-basket-bar").count(), 0, "Empty basket bar must stay hidden while browsing");
    const search = modal.getByRole("combobox", { name: "Find a food" });
    await page.route(/\/api\/foods\?q=sea\+bream&/, async (route) => {
      const response = await route.fetch();
      await new Promise((resolve) => setTimeout(resolve, 300));
      await route.fulfill({ response }).catch(() => {});
    });
    const oldRequest = page.waitForRequest((request) => new URL(request.url()).searchParams.get("q") === "sea bream");
    await search.fill("sea bream");
    await oldRequest;

    // Verify Chicken search puts chicken foods first (never favourited CoFID egg) and Chicken eggs still finds eggs
    await search.fill("chicken");
    await modal.locator(".food-suggestion").filter({ hasText: /Chicken breast/i }).first().waitFor();
    assert.equal(await modal.locator(".food-suggestion").filter({ hasText: /^Whole eggs|^Eggs, chicken/i }).count(), 0);
    await search.fill("chicken eggs");
    await modal.locator(".food-suggestion").filter({ hasText: /Whole eggs,/i }).first().waitFor();

    await search.fill("Ehgs");
    await modal.locator(".food-suggestion").filter({ hasText: "Whole eggs, boiled" }).waitFor();
    assert.equal(await modal.locator(".food-suggestion").filter({ hasText: /sea bream/i }).count(), 0);
    const eggRow = modal.locator(".food-result-row").filter({ hasText: "Whole eggs, boiled" }).first();
    if (await eggRow.locator(".food-result-star").getAttribute("aria-pressed") !== "true") {
      await eggRow.locator(".food-result-star").click();
    }
    await eggRow.locator('.food-result-star[aria-pressed="true"]').waitFor();
    assert.ok(await search.evaluate((input) => parseFloat(getComputedStyle(input).fontSize) >= 16));
    assert.equal(await page.evaluate(() => window.visualViewport.scale), 1);
    const bounds = await modal.boundingBox();
    assert.ok(bounds.width <= page.viewportSize().width);
    assert.ok(bounds.height <= page.viewportSize().height + 1);
    if (screenshotDir) {
      await mkdir(screenshotDir, { recursive: true });
      await page.screenshot({ path: `${screenshotDir}/${name}-search.png` });
    }
    const draftMealCount = (await db.query("SELECT count(*)::int AS count FROM meal WHERE user_id = $1", [ownerId])).rows[0].count;
    await modal.locator(".food-suggestion").filter({ hasText: "Whole eggs, boiled" }).click();
    await modal.getByRole("button", { name: /1 large egg \(~60 g edible, est\.\)/ }).waitFor();
    await modal.getByLabel("Portion measure", { exact: true }).selectOption("g");
    await modal.getByLabel("Portion amount", { exact: true }).fill("200");
    await modal.getByText(/^286 kcal ·/).waitFor();
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/${name}-portion.png` });
    await modal.getByRole("button", { name: "Add to basket", exact: true }).click();
    await modal.getByText("1 item in basket", { exact: true }).waitFor();
    await modal.getByRole("button", { name: "View basket", exact: true }).click();
    assert.equal(await modal.getByText("286 kcal", { exact: true }).count(), 2);
    assert.equal((await db.query("SELECT count(*)::int AS count FROM meal WHERE user_id = $1", [ownerId])).rows[0].count, draftMealCount);
    assert.equal(await modal.getByLabel("Calories", { exact: false }).count(), 0);
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/${name}-basket.png` });
    await modal.locator(".meal-details summary").click();
    await modal.getByLabel("Meal name", { exact: true }).fill(`${name} review meal`);
    let rejectSave = true;
    await page.route("**/api/nutrition", async (route) => {
      if (route.request().method() === "POST" && rejectSave) {
        rejectSave = false;
        return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ message: "Synthetic validation failure" }) });
      }
      return route.continue();
    });
    await modal.getByRole("button", { name: "Log meal", exact: true }).click();
    await modal.getByRole("alert").waitFor();
    assert.equal(await modal.getByLabel("Meal name", { exact: true }).inputValue(), `${name} review meal`);
    await modal.getByRole("button", { name: "Log meal", exact: true }).click();
    await modal.waitFor({ state: "hidden" });
    await page.unroute("**/api/nutrition");
    assert.equal(await page.evaluate(() => document.body.style.position), "");
    await page.getByRole("navigation").getByRole("button", { name: "Nutrition", exact: true }).click();
    const reviewMealCard = page.locator(".meal-card").filter({ hasText: `${name} review meal` });
    await reviewMealCard.waitFor();
    // Expand meal and save as favourite meal, then verify Favourites -> Meals re-logs it into basket
    await reviewMealCard.locator(".meal-toggle-head").click();
    await reviewMealCard.getByRole("button", { name: "Save meal", exact: true }).click();
    await reviewMealCard.getByRole("button", { name: "Saved meal", exact: true }).waitFor();
    const nutritionText = await page.locator("main").innerText();
    assert.equal(nutritionText.includes("7-Day Energy Balance"), true, "Nutrition must show 7-Day Energy Balance");
    assert.equal(nutritionText.includes("30-Day Energy Balance"), false, "30-Day balance must be inside drill-down, not cluttering Diary");
    assert.equal(nutritionText.includes("Finish logging"), false, "Nutrition must not show Finish logging button");
    await page.getByText("7-Day Energy Balance").click();
    await page.getByRole("tab", { name: "30 Days", exact: true }).click();
    await page.getByText("30-Day Energy Balance").waitFor();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await reviewMealCard.waitFor();
    await page.getByRole("button", { name: "Edit", exact: true }).last().click();
    await modal.getByRole("button", { name: /Edit Whole eggs, boiled/ }).click();
    await modal.getByLabel("Food name", { exact: true }).fill("oats");
    await modal.locator(".food-suggestion").filter({ hasText: "Porridge oats, unfortified" }).first().click();
    assert.equal(await modal.getByLabel("Calories", { exact: false }).inputValue(), "381");
    await modal.getByRole("button", { name: "Close composer" }).click();
    assert.equal(await page.evaluate(() => document.body.style.overflow), "");

    // Re-open Favourites -> Meals and verify tapping the saved meal puts items in the basket
    await fab.click();
    await page.getByRole("button", { name: "Search food", exact: true }).click();
    await modal.waitFor();
    await modal.getByRole("button", { name: "Favourites", exact: true }).click();
    await modal.getByRole("button", { name: "Meals", exact: true }).click();
    await modal.locator(".food-suggestion").filter({ hasText: `${name} review meal` }).first().click();
    await modal.getByRole("heading", { name: "Meal basket", exact: true }).waitFor();
    await modal.getByText("1 item in basket", { exact: true }).waitFor();
    await modal.getByRole("button", { name: "Close composer" }).click();

    if (name === "iphone") {
      await fab.click();
      await page.getByRole("button", { name: "Search food", exact: true }).click();
      await modal.waitFor();
      await page.setViewportSize({ width: 390, height: 430 });
      await search.click();
      // Check keyboard open with empty basket keeps empty bar hidden and suggestions visible
      assert.equal(await modal.locator(".meal-basket-bar").count(), 0);
      await search.fill("Eggs");
      await modal.locator(".food-suggestion").filter({ hasText: "Whole eggs, boiled" }).waitFor();
      const firstOptionBox = await modal.locator(".food-suggestion").first().boundingBox();
      assert.ok(firstOptionBox && firstOptionBox.y + firstOptionBox.height <= 430 + 24, "Food suggestions should stay visible above mobile keyboard");
      if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/${name}-keyboard-search.png` });
      await modal.locator(".food-suggestion").filter({ hasText: "Whole eggs, boiled" }).first().click();
      await modal.getByRole("button", { name: "Add to basket", exact: true }).click();
      await modal.getByRole("button", { name: "View basket", exact: true }).click();
      await modal.getByRole("button", { name: /Edit Whole eggs, boiled/ }).click();
      const calInput = modal.getByLabel("Calories", { exact: false });
      await calInput.click();
      await page.waitForTimeout(180);
      const sheetState = await modal.locator(".modal-sheet").getAttribute("data-keyboard");
      assert.equal(sheetState, "open");
      if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/${name}-keyboard-meal.png` });
      const calBox = await calInput.boundingBox();
      assert.ok(calBox && calBox.y >= 0 && calBox.y + calBox.height <= 430, "Focused Calories input must sit inside reduced mobile viewport");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await modal.getByRole("button", { name: "Done", exact: true }).click();
      await page.setViewportSize({ width: 390, height: 844 });
      await modal.getByRole("button", { name: "Log meal", exact: true }).waitFor();
      await modal.getByRole("button", { name: "Close composer" }).click();
    }

    await fab.click();
    await page.getByRole("button", { name: "Search food", exact: true }).click();
    await modal.waitFor();
    await search.fill("jacket potato");
    const potatoes = modal.locator(".food-suggestion");
    await potatoes.filter({ hasText: "McCain" }).first().waitFor();
    await potatoes.filter({ hasText: "Iceland" }).first().waitFor();
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/${name}-branded-results.png` });
    await potatoes.filter({ hasText: "Iceland" }).first().click();
    await modal.getByRole("region", { name: "Choose a portion" }).waitFor();
    await modal.getByRole("button", { name: "Add to basket", exact: true }).waitFor();
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/${name}-branded-portion.png` });
    await modal.getByRole("button", { name: "Add to basket", exact: true }).click();
    assert.equal(await search.inputValue(), "jacket potato");
    await potatoes.filter({ hasText: "McCain" }).first().click();
    await modal.getByRole("button", { name: "Add to basket", exact: true }).click();
    await modal.getByText("2 items in basket", { exact: true }).waitFor();
    await modal.getByRole("button", { name: "View basket", exact: true }).click();
    assert.equal(await modal.locator(".meal-basket-item").count(), 2);
    await modal.getByRole("button", { name: /^Remove / }).first().click();
    await modal.getByText("1 item in basket", { exact: true }).waitFor();
    await modal.getByRole("button", { name: "Add more food" }).click();
    assert.equal(await search.inputValue(), "jacket potato");
    await modal.getByRole("button", { name: "Close composer" }).click();

    const fixtureCode = "3073780828642";
    const fixtureProduct = {
      id: `off:${fixtureCode}`, barcode: fixtureCode, name: "Fixture Cheese", brand: "Example",
      foodType: "food", source: "Open Food Facts", basisAmount: 100, basisUnit: "g",
      details: { provenance: "community" }, defaultPortionId: "label-serving",
      portions: [
        { id: "g", label: "Grams", unit: "g", baseAmount: 1, defaultAmount: 100, estimated: false },
        { id: "label-serving", label: "Serving (20 g)", unit: "serving", baseAmount: 20, defaultAmount: 1, estimated: false },
      ],
    };
    await page.route(/\/api\/foods\?q=fixture\+cheese&view=all&products=1$/, (route) => route.fulfill({ json: {
      results: [{ id: fixtureProduct.id, name: fixtureProduct.name, kind: "food", food: fixtureProduct, savedFoodId: null, isFavourite: false, history: null }],
      saved: [], frequent: [], products: [fixtureProduct], ukStaples: [], catalogue: [], catalogueCount: 2887, providerMessage: null, nextCursor: null,
    } }));
    await page.route(`**/api/foods?barcode=${fixtureCode}`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 200));
      await route.fulfill({ json: { food: { ...fixtureProduct, calories: 210, proteinG: 25 } } });
    });
    await fab.click();
    await page.getByRole("button", { name: "Search food", exact: true }).click();
    await search.fill("fixture cheese");
    await modal.locator(".food-suggestion").filter({ hasText: "Fixture Cheese" }).click();
    await modal.getByText("Checking product nutrition…", { exact: true }).waitFor();
    await modal.getByText(/^42 kcal · 5 g protein/).waitFor();
    await modal.getByRole("button", { name: "Add to basket", exact: true }).click();
    await modal.getByText("1 item in basket", { exact: true }).waitFor();
    await modal.getByRole("button", { name: "Barcode", exact: true }).click();
    await modal.getByLabel("Food barcode").fill(fixtureCode);
    await modal.getByRole("button", { name: "Lookup", exact: true }).click();
    await modal.getByRole("button", { name: "Add to basket", exact: true }).click();
    await modal.getByText("2 items in basket", { exact: true }).waitFor();
    await modal.getByRole("button", { name: "Close composer" }).click();

    if (process.env.UI_FOCUS === "food") {
      console.log(`${name}: food search, stale response cancellation, provider failure, favourites, portions and multiple foods passed.`);
      await browser.close();
      browser = undefined;
      continue;
    }

    for (const tab of ["Today", "Training", "Nutrition", "Body"]) {
      await page.getByRole("navigation").getByRole("button", { name: tab, exact: true }).click();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      if (tab === "Training") {
        await page.getByRole("heading", { name: /Strain & Recovery|Training & Strain/ }).waitFor();
        await page.getByText(/Cardio Load|Daily Walking/).first().waitFor();
        await page.getByText("Muscular Load", { exact: true }).first().waitFor();
      }
      if (tab === "Body") {
        await page.getByRole("heading", { name: "Body", exact: true }).waitFor();
        await page.getByText("Physique Check-in & Timelapse").waitFor();
      }
      if (tab === "Nutrition") {
        await page.getByRole("button", { name: /^Fibre:/ }).click();
        await page.getByRole("heading", { name: "Fibre", exact: true }).waitFor();
        await page.getByRole("region", { name: "Fibre trends", exact: true }).waitFor();
        await page.getByRole("button", { name: "Back", exact: true }).click();
      }
    }

    const tabButton = (tab) => page.getByRole("navigation", { name: "FitnessTrackr views" }).getByRole("button", { name: tab, exact: true });
    const editWidgets = page.getByRole("button", { name: "Edit widgets", exact: true });
    const saveWidgets = async () => {
      await page.getByRole("button", { name: "Done", exact: true }).click();
      await editWidgets.waitFor();
    };
    const swipeLeft = (selector) => page.evaluate((targetSelector) => {
      const target = document.querySelector(targetSelector);
      const dispatch = (type, x, y) => {
        const touch = { identifier: 1, clientX: x, clientY: y };
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperties(event, {
          touches: { value: type === "touchend" ? [] : [touch] },
          changedTouches: { value: [touch] },
        });
        target.dispatchEvent(event);
      };
      dispatch("touchstart", 240, 160);
      dispatch("touchmove", 180, 162);
      dispatch("touchend", 100, 164);
    }, selector);

    await editWidgets.click();
    await page.getByRole("heading", { name: "Edit Body widgets", exact: true }).waitFor();
    await page.getByRole("button", { name: "Dismiss widget editing tip" }).click();
    await page.getByRole("button", { name: "Move Weight", exact: true }).click();
    const moveWeight = page.getByRole("dialog", { name: "Move Weight" });
    await moveWeight.getByRole("button", { name: "After Waist", exact: true }).click();
    await moveWeight.waitFor({ state: "hidden" });
    await page.getByRole("list", { name: "Body layout preview" }).waitFor();
    const bodyOrder = await page.getByRole("list", { name: "Body layout preview" }).getByRole("button", { name: /^Move / }).evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));
    assert.equal(bodyOrder.indexOf("Move Weight"), bodyOrder.indexOf("Move Waist") + 1);
    const otherCards = await page.getByRole("button", { name: /^Remove / }).evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute("aria-label")).filter((label) => label !== "Remove Waist"));
    for (const name of otherCards) {
      const remove = page.getByRole("button", { name, exact: true });
      await remove.click();
      await remove.waitFor({ state: "detached" });
    }
    await page.getByRole("button", { name: "Add widgets", exact: true }).click();
    const widgetPicker = page.getByRole("dialog", { name: "Add widgets" });
    await widgetPicker.getByRole("button", { name: "Add Weight", exact: true }).click();
    await widgetPicker.getByRole("button", { name: "Weight added", exact: true }).waitFor();
    await widgetPicker.getByRole("button", { name: "Close widget picker" }).click();
    await page.getByRole("button", { name: "Remove Weight", exact: true }).click();
    await saveWidgets();
    await page.locator(".body-metric-grid button").filter({ hasText: "Waist" }).waitFor();
    assert.equal(await page.locator(".body-metric-grid button").count(), 1);
    await page.reload();
    await tabButton("Body").click();
    await page.locator(".body-metric-grid button").filter({ hasText: "Waist" }).click();
    await swipeLeft(".screen .page-header");
    await page.getByRole("heading", { name: "Body", exact: true }).waitFor();
    assert.equal(await page.locator(".body-metric-grid button").count(), 1);
    await editWidgets.click();
    await page.getByRole("button", { name: "Reset to defaults", exact: true }).click();
    await saveWidgets();
    await page.getByText("Physique Check-in & Timelapse", { exact: true }).waitFor();

    await tabButton("Training").click();
    await editWidgets.click();
    await page.getByRole("button", { name: "Move Recovery", exact: true }).click();
    assert.equal(await page.getByRole("button", { name: "Dismiss widget editing tip" }).count(), 0);
    const moveRecovery = page.getByRole("dialog", { name: "Move Recovery" });
    await moveRecovery.getByRole("button", { name: "Before Overall Strain", exact: true }).click();
    await moveRecovery.waitFor({ state: "hidden" });
    await saveWidgets();
    assert.equal(await page.locator(".training-widget").first().getByRole("button", { name: "Recovery Insights", exact: true }).count(), 1);
    await page.getByRole("button", { name: "Overall Strain summary", exact: true }).click();
    await page.getByText("How’s the Strain Guide calculated?", { exact: true }).waitFor();
    await swipeLeft(".screen .page-header");
    await editWidgets.waitFor();
    await page.getByRole("button", { name: "Recovery Insights", exact: true }).click();
    await tabButton("Training").click();
    await editWidgets.waitFor();
    await editWidgets.click();
    await page.getByRole("button", { name: "Reset to defaults", exact: true }).click();
    await saveWidgets();

    await page.getByRole("button", { name: /Open updates/ }).click();
    await page.getByRole("button", { name: "Set up reminders", exact: true }).click();
    const reminderSettings = page.getByRole("dialog", { name: "Settings & Integrations" });
    await reminderSettings.getByText("18:30", { exact: true }).first().waitFor();
    await reminderSettings.getByRole("button", { name: "Back", exact: true }).click();
    await tabButton("Body").click();

    await page.getByRole("button", { name: "Open settings", exact: true }).click();
    {
        const goalsHeading = page.getByRole("heading", { name: "Goals & Profile", exact: true });
        const syncHeading = page.getByRole("heading", { name: "Sync, Timezone & Step Window", exact: true });
        await goalsHeading.waitFor();
        await syncHeading.waitFor();
        const goalsBox = await goalsHeading.boundingBox();
        const syncBox = await syncHeading.boundingBox();
        assert.ok(goalsBox && syncBox && goalsBox.y < syncBox.y, "Goals & Profile (Manual TDEE) must appear above Sync, Timezone & Step Window");
        await goalsHeading.click();
        await page.getByRole("tab", { name: "Manual TDEE", exact: true }).click();
        await page.getByRole("button", { name: "Save manual expenditure", exact: true }).waitFor();
        await syncHeading.click();
        const sourceSelect = page.getByLabel("Preferred expenditure mode");
        await sourceSelect.waitFor();
        const optionTexts = await sourceSelect.locator("option").allInnerTexts();
        assert.deepEqual(optionTexts, ["Manual TDEE entry", "Live Wearables (Fitbit / Apple Health / Garmin)"]);
        const settingsText = await page.locator("main").innerText();
        assert.equal(settingsText.includes("Wearables"), true, "Settings must include the shared Wearables setup");

        // Stage 6: Goals & Profile -> Steps & HR (walking contribution) settings
        await goalsHeading.click();
        await page.getByRole("tab", { name: "Steps & HR", exact: true }).click();
        const stepThresholdInput = page.getByRole("spinbutton", { name: "Daily step goal" });
        await stepThresholdInput.fill("11000");
        await page.getByRole("button", { name: "Save strain & walking settings", exact: true }).click();
        await page.getByText("Strain & walking settings saved.").waitFor();
        await page.locator(".toast-dismiss").click();

        const appsHeading = page.getByRole("heading", { name: "Connected Apps & Wearables", exact: true });
        await appsHeading.waitFor();
        await appsHeading.click();
        await page.getByRole("tab", { name: /Fitbit \(Google\)/ }).click();
        const syncButton = page.getByRole("button", { name: "Sync Now", exact: true });
        await syncButton.waitFor();
        const status = { available: true, connected: true, status: "connected", accountLabel: "synthetic@example.test", canWriteNutrition: true, mealSync: { pending: 0, failed: 1, verified: 2, lastVerifiedAt: "2026-11-17T12:00:00Z", lastError: "Google meal creation returned HTTP 400; check serving.food_measurement_unit." } };
        const requests = [];
        await page.route("**/api/integrations/google/push", async (route) => {
          if (route.request().method() === "POST") requests.push(route.request().postDataJSON());
          await route.fulfill({ contentType: "application/json", body: JSON.stringify({ mealsQueued: 1, nextCursor: null, status }) });
        });
        await syncButton.click();
        await page.getByText(/2 verified in Google/).waitFor();
        await page.getByText(/check serving.food_measurement_unit/).waitFor();
        assert.ok(requests[0].from, "Sync Now queues the last 14 days");
        await page.getByRole("button", { name: "Backfill all meals", exact: true }).click();
        await page.waitForFunction(() => [...document.querySelectorAll("button")].some((button) => button.textContent.includes("Sync Now") && !button.disabled));
        assert.equal(requests.at(-1).allHistory, true);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
        const feedbackBox = await page.locator(".feedback").boundingBox();
        const logBox = await page.getByRole("button", { name: "Quick log", exact: true }).boundingBox();
        assert.ok(feedbackBox.y + feedbackBox.height <= logBox.y || feedbackBox.x + feedbackBox.width <= logBox.x, "Sync feedback must not overlap Quick log");
        if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/${name}-google-sync.png` });
        await page.getByRole("button", { name: "Back", exact: true }).click();
    }

    // Stage 6 & 7: Tapping Overall Strain on Today opens dedicated Strain view, and Recovery opens via its own entry point
    await page.getByRole("navigation").getByRole("button", { name: "Today", exact: true }).click();
    await page.getByRole("button", { name: "Overall Strain summary", exact: true }).click();
    await page.getByRole("heading", { name: /Today's Strain|Strain/, exact: false }).waitFor();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByRole("navigation").getByRole("button", { name: "Training", exact: true }).click();
    await page.getByRole("heading", { name: /Training & Strain|Strain & Recovery/, exact: false }).waitFor();
    const recoveryButton = page.getByRole("button", { name: "Recovery Insights", exact: true });
    await recoveryButton.waitFor();
    const anatomyRegion = page.getByRole("region", { name: "Muscle Training Map", exact: true });
    await anatomyRegion.locator(".muscle-svg path").nth(40).waitFor();
    assert.ok(await anatomyRegion.locator(".muscle-svg path").count() > 40);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    if (screenshotDir) {
      await page.screenshot({ path: `${screenshotDir}/${name}-training.png`, fullPage: true });
      await anatomyRegion.screenshot({ path: `${screenshotDir}/${name}-anatomy-front.png` });
      await anatomyRegion.getByRole("button", { name: "Back", exact: true }).click();
      await anatomyRegion.screenshot({ path: `${screenshotDir}/${name}-anatomy-back.png` });
    }
    await recoveryButton.click();
    const recoveryRegion = page.getByRole("region", { name: "Recovery Insights", exact: true });
    await recoveryRegion.waitFor();
    await recoveryRegion.getByText("Recovery", { exact: true }).waitFor();

    assert.equal(await recoveryRegion.locator(".bevel-ring-center").innerText(), "—", "No recorded sleep or baseline must never produce a recovery percentage");
    assert.match(await recoveryRegion.innerText(), /needs completed sleep/);
    await page.getByRole("button", { name: "Back", exact: true }).first().click();

    // Multi-workout same-day runs, Daily Steps scroll, Activities -> Daily Walking Back scroll, and See all N meals
    await db.query(
      "INSERT INTO daily_energy(user_id,day,source,total_kcal,active_kcal,steps,synced_at) VALUES($1,$2,'google',2450,550,9240,now()) ON CONFLICT (user_id,day,source) DO UPDATE SET steps=9240,total_kcal=2450",
      [ownerId, calendarToday],
    );
    await db.query(
      "INSERT INTO daily_workout(user_id,source,session_id,day,title,exercise_type,start_time,end_time,duration_seconds,distance_meters,avg_hr_bpm,calories_kcal) VALUES($1,'apple','run-am',$2,'running','running',$3,$4,1800,5000,152,380),($1,'google','run-pm',$2,'Morning 5K Tempo','running',$5,$6,1500,5000,164,340) ON CONFLICT (user_id,source,session_id) DO NOTHING",
      [ownerId, calendarToday, `${calendarToday}T07:00:00Z`, `${calendarToday}T07:30:00Z`, `${calendarToday}T17:00:00Z`, `${calendarToday}T17:25:00Z`],
    );
    const fitbitRes = await context.request.post(`${origin}/api/nutrition`, {
      headers: { Origin: origin },
      data: { action: "preferences", data: { preferredEnergySource: "google", wearableProfile: "full", trackingMode: "fitbit" } },
    });
    assert.equal(fitbitRes.status(), 200);
    for (let m = 1; m <= 4; m++) {
      await context.request.post(`${origin}/api/nutrition`, {
        headers: { Origin: origin },
        data: {
          action: "log",
          data: {
            day: calendarToday,
            time: `1${m}:00`,
            name: `${name} quick meal ${m}`,
            category: "snacks",
            idempotencyKey: `ui-count-${name}-${m}`,
            items: [{ name: "Banana, raw", amount: 1, unit: "item", calories: 95, proteinG: 1.4, estimationMethod: "standard_portion" }],
          },
        },
      });
    }
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("navigation").getByRole("button", { name: "Today", exact: true }).click();
    const workoutsSection = page.getByRole("region", { name: "Workouts today", exact: true });
    await workoutsSection.waitFor();
    await workoutsSection.getByRole("button", { name: /Running.*Apple Health/i }).waitFor();
    await workoutsSection.getByRole("button", { name: /Morning 5K Tempo.*Google Health/i }).waitFor();

    // Tapping exact second run opens its own detail and verifies notes accordion, drum marker selector, AI links, and Back scroll restore
    const tempoBtn = workoutsSection.getByRole("button", { name: /Morning 5K Tempo/i });
    await tempoBtn.scrollIntoViewIfNeeded();
    const homeScrollBefore = await page.evaluate(() => window.scrollY);
    await tempoBtn.click();
    await page.getByRole("heading", { name: "Morning 5K Tempo", exact: true }).waitFor();

    // Collapsible Athlete Context & Notes: starts collapsed, expands, saves, collapses back
    const notesTrigger = page.locator(".notes-accordion-trigger");
    await notesTrigger.waitFor();
    assert.equal(await notesTrigger.getAttribute("aria-expanded"), "false", "Athlete Context & Notes must start collapsed");
    await notesTrigger.click();
    assert.equal(await notesTrigger.getAttribute("aria-expanded"), "true");
    await page.getByLabel("RPE (1–10)").fill("7");
    await page.getByRole("button", { name: "Save Workout Notes", exact: true }).click();
    await page.waitForFunction(() => document.querySelector(".notes-accordion-trigger")?.getAttribute("aria-expanded") === "false");
    assert.ok((await notesTrigger.innerText()).includes("RPE 7/10"), "Collapsed notes tab must show saved RPE summary");

    // Workout Event Markers: Apple-style Minutes/Seconds wheel bounded to workout duration (25:00 for 1500s)
    await page.getByRole("button", { name: "Add Marker", exact: true }).click();
    const minSelect = page.getByLabel("Marker minutes", { exact: true });
    const secSelect = page.getByLabel("Marker seconds", { exact: true });
    const scrubber = page.getByLabel("Marker time scrubber", { exact: true });
    await minSelect.waitFor();
    assert.equal(await scrubber.getAttribute("max"), "1500", "Scrubber max must match workout duration in seconds");
    await minSelect.selectOption("8");
    await secSelect.selectOption("30");
    await page.getByRole("button", { name: "Save Event Marker", exact: true }).click();
    await page.getByText("8:30", { exact: false }).first().waitFor();

    // Analyse with AI native links
    for (const labelName of ["ChatGPT", "Claude", "Gemini"]) {
      const link = page.getByRole("link", { name: new RegExp(labelName) }).first();
      await link.waitFor();
      assert.equal(await link.getAttribute("target"), "_blank");
    }

    await page.getByRole("button", { name: "Back", exact: true }).first().click();
    await workoutsSection.waitFor();
    const homeScrollAfter = await page.evaluate(() => window.scrollY);
    assert.ok(Math.abs(homeScrollAfter - homeScrollBefore) <= 120, `Back from workout should restore Home scroll (${homeScrollBefore} -> ${homeScrollAfter})`);

    // Also verify tapping first run ("Running") opens its exact session detail
    await workoutsSection.getByRole("button", { name: /^Running/i }).click();
    await page.getByRole("heading", { name: "Running", exact: true }).waitFor();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await workoutsSection.waitFor();

    // Verify Today's Strain opens dedicated Strain detail with contributing activities
    await page.locator(".triple-ring-grid button").filter({ hasText: "Strain" }).first().click();
    await page.getByRole("heading", { name: "Today's Strain", exact: true }).waitFor();
    const contribSection = page.getByRole("region", { name: "Contributing activities", exact: true });
    await contribSection.getByRole("button", { name: /Running/i }).waitFor();
    await contribSection.getByRole("button", { name: /Morning 5K Tempo/i }).waitFor();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await workoutsSection.waitFor();

    // Tapping Daily Steps opens Training at "Walking · last 7 days"
    await page.getByRole("button", { name: /Daily Steps/i }).click();
    await page.locator("#walking-last-7-days").waitFor();
    await page.waitForTimeout(350);
    const walkingBox = await page.locator("#walking-last-7-days").boundingBox();
    assert.ok(walkingBox && walkingBox.y >= -40 && walkingBox.y < page.viewportSize().height, "Walking last 7 days section should scroll into view");

    // Activities -> Daily Walking -> Back restores Activities list scroll position
    await page.getByRole("button", { name: /Workout trends/i }).click();
    await page.getByRole("heading", { name: "Workout trends", exact: true }).waitFor();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByRole("button", { name: /Daily Walking/i }).first().scrollIntoViewIfNeeded();
    const trainingScrollBefore = await page.evaluate(() => window.scrollY);
    await page.getByRole("button", { name: /Daily Walking/i }).first().click();
    await page.getByRole("heading", { name: "Daily Walking", exact: true }).waitFor();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByRole("button", { name: /Daily Walking/i }).first().waitFor();
    const trainingScrollAfter = await page.evaluate(() => window.scrollY);
    assert.ok(Math.abs(trainingScrollAfter - trainingScrollBefore) <= 120, `Back from Daily Walking must restore scroll (${trainingScrollBefore} -> ${trainingScrollAfter})`);

    // Home -> See all N meals -> Nutrition Food Log
    await page.getByRole("navigation").getByRole("button", { name: "Today", exact: true }).click();
    await page.getByRole("button", { name: /^See all \d+ meals/i }).click();
    await page.locator("#food-log").waitFor();
    await page.waitForTimeout(350);
    const foodLogBox = await page.locator("#food-log").boundingBox();
    assert.ok(foodLogBox && foodLogBox.y >= -40 && foodLogBox.y < page.viewportSize().height, "See all meals must land at Food Log");

    // Reset manual mode & temporary fitbit fixtures cleanly before next viewport iteration
    await db.query("DELETE FROM meal_gallery_share WHERE user_id=$1", [ownerId]);
    await db.query("DELETE FROM daily_strain WHERE user_id=$1 AND day=$2", [ownerId, calendarToday]);
    await db.query("DELETE FROM daily_recovery WHERE user_id=$1 AND day=$2", [ownerId, calendarToday]);
    await db.query("DELETE FROM daily_energy WHERE user_id=$1 AND day=$2", [ownerId, calendarToday]);
    await db.query("DELETE FROM workout_marker WHERE user_id=$1 AND session_id IN ('run-am','run-pm')", [ownerId]);
    await db.query("DELETE FROM daily_workout WHERE user_id=$1 AND session_id IN ('run-am','run-pm')", [ownerId]);
    const manualRes = await context.request.post(`${origin}/api/nutrition`, {
      headers: { Origin: origin },
      data: { action: "preferences", data: { preferredEnergySource: "manual", wearableProfile: "full", trackingMode: "manual" } },
    });
    assert.equal(manualRes.status(), 200);


    await page.getByRole("navigation").getByRole("button", { name: "Nutrition", exact: true }).click();
    const londonToday = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
    const bgMealRes = await context.request.post(`${origin}/api/nutrition`, {
      headers: { Origin: origin },
      data: {
        action: "log",
        data: {
          day: londonToday,
          time: "19:45",
          name: `${name} auto-synced bowl`,
          category: "dinner",
          idempotencyKey: `ui-auto-sync-${name}`,
          items: [{ name: "Greek yoghurt", amount: 150, unit: "g", calories: 140, proteinG: 15, carbsG: 6, fatG: 5, estimationMethod: "weighed" }],
        },
      },
    });
    assert.equal(bgMealRes.status(), 200);
    await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
    await page.locator(".meal-card").filter({ hasText: `${name} auto-synced bowl` }).waitFor();

    // Verify Food Gallery Share -> Done teal button, filter ordering, and redesigned public /share/food/[token]
    const tinyWebp = "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=";
    await db.query("UPDATE meal SET photo_data=$1 WHERE user_id=$2 AND idempotency_key=$3", [tinyWebp, ownerId, `ui-auto-sync-${name}`]);
    await page.getByRole("button", { name: "Gallery", exact: true }).click();
    await page.getByRole("heading", { name: "Food Gallery", exact: true }).waitFor();
    await page.getByRole("button", { name: "Share", exact: true }).click();
    const doneBtn = page.getByRole("button", { name: "Done", exact: true });
    await doneBtn.waitFor();
    assert.ok((await doneBtn.getAttribute("class") ?? "").includes("btn-teal"), "Gallery Done button must stand out with btn-teal");
    const sharePanelBox = await page.getByRole("region", { name: "Share food gallery", exact: true }).boundingBox();
    const filterBox = await page.locator(".food-gallery-filters").boundingBox();
    assert.ok(sharePanelBox && filterBox && sharePanelBox.y < filterBox.y, "Share panel must appear above date range filters");
    await page.locator(".food-photo-tile").filter({ hasText: `${name} auto-synced bowl` }).first().click();
    await page.getByRole("button", { name: /Create link · 1 selected/i }).click();
    await page.getByText("Gallery link created.", { exact: true }).waitFor();
    const createdShareHref = await page.locator(".food-share-link a").first().getAttribute("href");
    assert.ok(createdShareHref && createdShareHref.startsWith("/share/food/"), "Share link must be created");
    await page.goto(`${origin}${createdShareHref}`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Shared meal log", exact: true }).waitFor();
    const sharedTile = page.locator(".food-photo-tile").filter({ hasText: `${name} auto-synced bowl` }).first();
    await sharedTile.waitFor();
    assert.ok((await sharedTile.innerText()).includes("140 kcal"), "Shared gallery tile must display meal calories");
    await sharedTile.click();
    await page.getByRole("region", { name: "Meal nutrition metrics", exact: true }).waitFor();
    await page.getByText("Greek yoghurt", { exact: false }).waitFor();
    await page.goto(`${origin}/?tab=Nutrition`, { waitUntil: "networkidle" });
    await page.getByRole("navigation").getByRole("button", { name: "Nutrition", exact: true }).click();

    // Stage 1 regression: toast auto-dismiss (~3s), manual dismiss, and live camera barcode scanner
    await fab.click();
    await page.getByRole("button", { name: "Search food", exact: true }).click();
    await page.getByRole("button", { name: "Barcode", exact: true }).click();
    await page.evaluate(() => {
      window.__stoppedCameraTracks = 0;
      const fakeStream = typeof MediaStream !== "undefined" ? new MediaStream() : {};
      fakeStream.getTracks = () => [{ stop: () => { window.__stoppedCameraTracks += 1; } }];
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: { getUserMedia: async () => fakeStream },
      });
      HTMLMediaElement.prototype.play = async () => undefined;
      Object.defineProperty(HTMLMediaElement.prototype, "readyState", { configurable: true, get: () => 2 });
      window.BarcodeDetector = class {
        static async getSupportedFormats() { return ["ean_13"]; }
        async detect() { return [{ rawValue: "5000112637922" }]; }
      };
    });
    await page.route("**/api/foods?barcode=5000112637922", async (route) => {
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          food: {
            id: "off:5000112637922",
            name: "Scanned Zero Drink",
            brand: "Test",
            foodType: "drink",
            basisAmount: 100,
            basisUnit: "ml",
            calories: 1,
            proteinG: 0,
            carbsG: 0,
            fatG: 0,
            fibreG: 0,
            portions: [{ id: "ml", label: "ml", unit: "ml", baseAmount: 1, defaultAmount: 330, estimated: false }],
            defaultPortionId: "ml",
            sourceName: "Open Food Facts",
          },
        }),
      });
    });
    await page.getByRole("button", { name: "Scan", exact: true }).click();
    await page.getByText("Scanned Zero Drink").waitFor();
    assert.equal(await page.evaluate(() => window.__stoppedCameraTracks >= 1), true, "Camera stream tracks must stop after scan");
    await page.getByRole("button", { name: "Close composer", exact: true }).click();

    // Verify success toast auto-dismisses after ~3s
    await page.getByRole("button", { name: "Open settings", exact: true }).click();
    await page.getByRole("heading", { name: "Sync, Timezone & Step Window", exact: true }).click();
    await page.getByRole("button", { name: "Save preferences", exact: true }).click();
    const toast = page.locator(".feedback");
    await toast.waitFor({ state: "visible" });
    await page.getByRole("button", { name: "Dismiss notification", exact: true }).waitFor();
    await toast.waitFor({ state: "hidden", timeout: 5000 });

    console.log(`${name}: food suggestions, input sizing, modal bounds, portion scaling, failed-save recovery, inline autocomplete, keyboard viewport, Bevel steppers, non-Fitbit hiding, settings ordering, auto-refresh, toast auto-dismiss, barcode scanner and tab overflow passed.`);
    await browser.close(); browser = undefined;
  }
} finally {
  await browser?.close();
  if (app && app.exitCode === null) { const exit = once(app, "exit"); app.kill(); await exit; }
  await database.stop(); await db.close();
}
