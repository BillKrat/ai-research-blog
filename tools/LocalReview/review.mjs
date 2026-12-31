import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { once } from "node:events";
import http from "node:http";
import assert from "node:assert/strict";

const { chromium } = createRequire(process.cwd() + "/package.json")(
  process.env.PLAYWRIGHT_CORE || "playwright-core",
);
const [, , url, mode] = process.argv;
assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
const tagReview = mode === "--windows-tags";
const check = tagReview || mode === "--smoke";
const tagName = "Windows review label";
let tagId;
const file = "local-password";
if (!existsSync(file)) {
  // The normal first-site middleware needs a real-looking domain on the loopback request.
  await new Promise((resolve, reject) => {
    http
      .get(url + (tagReview ? "/api/public/site" : "/"), { headers: { host: "review.test" } }, (response) => {
        response.resume();
        response.on("end", resolve);
      })
      .on("error", reject);
  });
  writeFileSync(file, randomBytes(28).toString("hex") + "Ab7!", {
    flag: "wx",
    mode: 0o600,
  });
}
const password = readFileSync(file, "utf8");
async function post(path, body, token) {
  return fetch(url + "/api/auth/" + path, {
    method: "POST",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      ...(token && { Authorization: "Bearer " + token }),
    },
    body: JSON.stringify(body),
  });
}
const login = (password) => post("token", { userName: "Admin", password });
if (!existsSync("initialized")) {
  const first = await login("Admin");
  if (tagReview) console.log("Initial local sign-in HTTP", first.status);
  if (first.ok) {
    const { accessToken, mustChangePassword } = await first.json();
    assert.equal(mustChangePassword, true);
    const changed = await post(
      "change-password",
      { currentPassword: "Admin", newPassword: password },
      accessToken,
    );
    assert.ok(changed.ok, "Local password change failed");
  }
  assert.ok((await login(password)).ok, "Local account setup failed");
  writeFileSync("initialized", "review.test");
}
if (!existsSync("item")) {
  const auth = await login(password);
  assert.ok(auth.ok);
  const headers = {
    Authorization: "Bearer " + (await auth.json()).accessToken,
  };
  const api = url + "/api/collaboration";
  if (tagReview) {
    const tag = await fetch(url + "/api/collaboration-tags", {
      method: "POST", headers: {...headers, "Content-Type": "application/json"},
      body: JSON.stringify({entityId: "", values: {Name: tagName}}),
    });
    assert.ok(tag.ok, "Could not save local review tag: " + tag.status);
    tagId = (await tag.json()).entity.entityId;
    assert.ok(tagId);
  }
  const created = await fetch(api, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      entityId: "",
      values: {
        Kind: "Developer",
        ...(tagReview && { Tags: tagId }),
        Title: tagReview ? "Windows Collaboration review" : "Mac review · Collaboration Chat",
        Content: tagReview ? "Windows database-backed review" :
          "Try a conversation, draft a summary and decide what to save. This item lives only on this Mac.",
      },
    }),
  });

  assert.ok(created.ok);
  writeFileSync("item", (await created.json()).entity.entityId);
}
const id = readFileSync("item", "utf8");
const target = "/admin/collaboration/" + id;

const browser = await chromium.launch({
  channel: "chrome",
  headless: check,
  chromiumSandbox: true,
});
try {
  const page = await browser.newPage({ viewport: null });
  page.setDefaultTimeout(12000);
  page.on("response", (r) => {
    if (r.status() >= 400) console.log(r.status(), new URL(r.url()).pathname);
  });
  if (tagReview) {
    await page.route("**/*", route => {
      const request = route.request();
      if (new URL(request.url()).origin !== url ||
          (request.method() === "POST" && request.url().endsWith("/chat"))) return route.abort();
      return route.continue();
    });
  }
  await page.goto(url + "/login?returnUrl=" + target);
  await page.locator("[formControlName=userName]").fill("Admin");
  await page.locator("[formControlName=password]").fill(password);
  const loaded = page.waitForResponse(
    (r) => r.url().startsWith(url + "/api/collaboration/" + id) && r.ok(),
  );
  await page.locator("button[type=submit]").click();
  const response = await loaded;
  if (tagReview) {
    const form = await response.json();
    assert.ok(String(form.entity.values.Tags).includes(tagId), "Saved item lost its tag");
    const selected = page.getByRole('checkbox', {name: tagName, exact: true});
    await selected.waitFor();
    assert.ok(await selected.isChecked());
  }
  await page.waitForURL(url + target);
  await page
    .locator('button[aria-label="Collaboration Chat"][aria-expanded]')
    .click();
  const panel = page.locator('aside[aria-label="Collaboration Chat"]');
  await panel.waitFor();
  if (check) await panel.locator('textarea[rows="3"]').waitFor();
  if (tagReview) {
    const sharing = panel.getByLabel("Include saved item and recent replies");
    assert.ok(await sharing.isChecked());
    await panel.getByRole("button", {name: "What does the AI receive?"}).click();
    await panel.getByRole("dialog").getByRole("table").waitFor();
    await page.keyboard.press("Escape");
    await panel.getByRole("dialog").waitFor({state: "hidden"});
    await panel.locator("summary").click();
    const preview = panel.getByLabel("Text sent with your chat");
    const saved = await preview.inputValue();
    assert.ok(saved.includes(tagName), "Saved tag label absent from Chat preview");
    assert.ok(!saved.includes(tagId), "Internal tag ID present in Chat preview");
    await panel.getByRole("checkbox", {name:"Details", exact:true}).uncheck();
    await page.waitForFunction(label => !document.querySelector('aside textarea[rows="7"]').value.includes(label), tagName);
    await preview.fill("Reviewed local excerpt");
    await panel.getByRole("button", {name:"Discard edits and use saved sections"}).click();
    await sharing.uncheck();
    await preview.waitFor({state: "detached"});
    console.log("PASS: database-backed tag, sign-in, form, Chat preview, dialog/Escape, exclusion, edit/discard and opt-out.");
  }
  console.log("Signed in to local Collaboration.");
  if (!check)
    await Promise.race([once(page, "close"), once(browser, "disconnected")]);
} finally {
  await browser.close();
}
