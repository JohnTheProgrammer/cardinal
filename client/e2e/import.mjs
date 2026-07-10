// E2E: the deck editor's "Import list" turns a "<count> <Card Name>" list into
// a populated decklist. Uses real names read from the MTG pool so matching is
// exercised for real. Run: node e2e/import.mjs [previewUrl]
import { chromium } from 'playwright-core';

const PREVIEW = process.argv[2] ?? 'http://localhost:4611/';
const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  args: ['--headless=new', '--disable-gpu', '--enable-unsafe-swiftshader', '--no-sandbox'],
});
let failures = 0;
const ok = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) failures++; };

try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto(PREVIEW);
  await page.waitForSelector('button[data-game="mtg"]', { timeout: 20000 });
  await page.click('button[data-game="mtg"]');       // switch to the MTG tab
  await page.click('#cgc-new-deck');                 // open a fresh editor
  await page.waitForSelector('#cgc-pool li');

  // read three real card names from the pool + one basic land if present
  const names = await page.evaluate(() => {
    const txt = li => li.querySelector('span')?.textContent?.trim();
    const all = [...document.querySelectorAll('#cgc-pool li')].map(txt).filter(Boolean);
    const basic = all.find(n => /^(Plains|Island|Swamp|Mountain|Forest)$/.test(n));
    return { picks: all.slice(0, 3), basic };
  });
  ok(names.picks.length === 3, `read ${names.picks.length} card names from the pool`);

  const lines = [
    `2 ${names.picks[0]}`,
    `3 ${names.picks[1]}`,
    `1 ${names.picks[2]}`,
    `1 This Card Does Not Exist`, // should be reported, not silently dropped
  ];
  let expected = 2 + 3 + 1;
  if (names.basic) { lines.push(`7 ${names.basic}`); expected += 7; }
  const listText = lines.join('\n');

  await page.click('#cgc-import');
  await page.waitForSelector('#cgc-import-text');
  await page.fill('#cgc-import-text', listText);
  await page.click('#cgc-import-confirm');

  // decklist should now hold `expected` cards; grouped rows show "N× Name"
  await page.waitForSelector('#cgc-decklist li', { timeout: 4000 });
  const total = await page.evaluate(() => {
    return [...document.querySelectorAll('#cgc-decklist li')].reduce((n, li) => {
      const m = /^(\d+)×/.exec(li.textContent.trim());
      return n + (m ? Number(m[1]) : 0);
    }, 0);
  });
  ok(total === expected, `decklist holds ${total} cards (expected ${expected})`);

  const report = await page.evaluate(() => document.querySelector('#cgc-import-report')?.textContent ?? '');
  ok(/This Card Does Not Exist/.test(report), 'unmatched line is reported, not dropped');

  await browser.close();
  console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
  process.exit(failures === 0 ? 0 : 1);
} catch (e) {
  console.error('THREW:', e.message);
  await browser.close();
  process.exit(1);
}
