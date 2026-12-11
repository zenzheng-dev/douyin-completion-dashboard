// 显式运行：node --test tests/browser.test.mjs（需要已安装 Playwright 和本机 Chrome）
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { renderHtml } from '../scripts/dashboard.mjs';

test('离线看板交互、手机布局与文案注入', async () => {
  let pw;
  try { pw = await import('playwright'); } catch { pw = createRequire(process.execPath)('playwright'); }
  const browser = await pw.chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage(); const errors = []; const requests = [];
    page.on('pageerror', e => errors.push(e.message)); page.on('request', r => requests.push(r.url()));
    const base = { account_key: 'demo', published_at: '2026年01月01日 12:00', source_scope: 'demo', collected_at: '2026-01-02T00:00:00Z' };
    const records = [
      { ...base, title: '虚构示例甲', completion_rate_percent: 3.3, plays_display: '1.2万' },
      { ...base, title: '虚构示例乙', completion_rate_percent: 20, plays_display: '300' },
      { ...base, title: '</script><img src=x onerror="window.hacked=true">', completion_rate_percent: 0, plays_display: '-' }
    ];
    await page.setContent(renderHtml({ status: 'success', collected_at: base.collected_at, records }, [{ ...records[0], collected_at: '2026-01-01T00:00:00Z', completion_rate_percent: 2 }]));
    assert.equal(await page.locator('#count').innerText(), '3');
    assert.equal(await page.locator('#table tr').count(), 3);
    assert.equal(await page.locator('#scatter circle').count(), 2);
    await page.locator('#search').fill('示例乙'); assert.equal(await page.locator('#table tr').count(), 1);
    await page.locator('#search').fill(''); await page.locator('#sort').selectOption('date');
    await page.locator('#limit').selectOption('all'); assert.equal(await page.locator('#bars rect').count(), 3);
    assert.equal(await page.locator('#trend polyline').count(), 1);
    await page.locator('#video').selectOption('1'); assert.match(await page.locator('#trend').innerText(), /暂无历史趋势/);
    assert.equal(await page.evaluate(() => window.hacked), undefined);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []); assert.deepEqual(requests, []);
  } finally { await browser.close(); }
});
