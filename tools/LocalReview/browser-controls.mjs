import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const require = createRequire(path.join(process.cwd(), 'package.json'));
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const build = path.join(process.cwd(), 'dist/ai-blog-research-ui/browser');
const origin = 'http://127.0.0.1:4173';
const item = '/api/collaboration/windows-review';
const detail = '/admin/collaboration/windows-review';
const entity = {
  entityId: 'windows-review',
  values: { Title: 'Windows review', Content: 'Long content '.repeat(1800), Tags: 'fixture-tag-id', Branch: 'review-branch' },
  display: { Tags: 'Usability' },
};
const replies = [{ id: 'reply', author: 'Reviewer', kind: 'Comment', created: '2026-12-31T10:00:00Z', body: 'Recent reply fixture' }];
const posted = [];
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  page.setDefaultTimeout(10000);
  page.on('pageerror', e => console.error(e.message));
  await page.addInitScript(() => {
    sessionStorage.setItem('auth.accessToken', 'local-ui-fixture');
    sessionStorage.setItem('auth.expiresAtUtc', new Date(Date.now() + 600000).toISOString());
  });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith('/api/')) {
      if (route.request().method() === 'POST' && url.pathname === item + '/chat') {
        posted.push(route.request().postDataJSON());
        return route.fulfill({ contentType: 'text/plain', body: '{"text":"Fixture response"}\n{"done":true}\n' });
      }
      if (route.request().method() !== 'GET') return route.abort();
      let json = [];
      if (url.pathname === '/api/admin/menu') json = { sections: [] };
      if (url.pathname === '/api/auth/rights') json = { rights: [] };
      if (url.pathname === '/api/tenant/mine') json = { tenants: [], actingId: null };
      if (url.pathname === item) json = { schema: {schemaIri: 'urn:collaboration', fields: []}, entity };
      if (url.pathname === item + '/comments') json = replies;
      if (url.pathname === item + '/chat') json = { enabled: true, provider: 'Fixture', model: 'local' };
      if (url.pathname === '/api/public/startup') json = { answers: {} };
      return route.fulfill({ json });
    }
    const filename = url.pathname === detail ? 'index.html' : url.pathname.slice(1);
    const file = path.resolve(build, filename);
    if (!file.startsWith(build + path.sep)) return route.abort();
    try {
      return await route.fulfill({body: await readFile(file), contentType: types[path.extname(file)] || 'application/octet-stream'});
    } catch { return route.fulfill({status: 404, body: ''}); }
  });
  await page.goto(origin + detail);
  await page.locator('adv-collaboration-chat button[aria-expanded]').click();
  const panel = page.locator('aside[aria-label="Collaboration Chat"]');
  const sharing = panel.getByLabel('Include saved item and recent replies');
  assert.ok(await sharing.isChecked());
  await panel.getByRole('button', {name:'What does the AI receive?'}).click();
  const dialog = panel.getByRole('dialog');
  assert.ok(await dialog.isVisible());
  assert.deepEqual(await dialog.locator('thead th').allTextContents(), ['Information','Off','On']);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  assert.ok(await panel.isVisible());
  await panel.locator('summary').click();
  const preview = panel.getByLabel('Text sent with your chat');
  const original = await preview.inputValue();
  assert.match(original, /Tags: Usability/);
  assert.doesNotMatch(original, /fixture-tag-id/);
  assert.match(original, /Recent reply fixture/);
  assert.ok(original.length <= 16000);
  assert.match(await panel.locator('.warning').innerText(), /Content shortened/);
  await panel.getByRole('checkbox', {name:'Replies', exact:true}).uncheck();
  await page.waitForFunction(() => !document.querySelector('aside textarea[rows="7"]').value.includes('Recent reply fixture'));
  await preview.fill('Edited context only');
  const message = panel.getByLabel('Message', {exact:true});
  async function send(text) {
    await message.fill(text);
    const response = page.waitForResponse(r => r.url().endsWith(item + '/chat') && r.request().method() === 'POST');
    await panel.locator('button').filter({has:page.locator('mat-icon', {hasText:/^send$/})}).click();
    await response;
  }
  await send('First question');
  assert.equal(posted.at(-1).context, 'Edited context only');
  await panel.getByRole('button', {name:'Discard edits and use saved sections'}).click();
  await page.waitForFunction(() => document.querySelector('aside textarea[rows="7"]').value.includes('Tags: Usability'));
  await sharing.uncheck();
  await preview.waitFor({state: 'detached'});
  await send('Second question');
  assert.equal(posted.length, 2);
  assert.equal(posted[1].context, '');
  console.log('PASS: sharing default, comparison dialog and Escape, preview, tag label, truncation, exclusions, edited payload, discard edits and opt-out payload.');
} finally {
  await browser.close();
}
