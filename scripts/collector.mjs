import { mkdir, readFile, writeFile, rename, appendFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { COVERAGE, parseCard } from './core.mjs';

const command = process.argv[2] || 'help';
const option = (name, fallback) => { const i = process.argv.indexOf(name); if (i < 0) return fallback; if (!process.argv[i + 1] || process.argv[i + 1].startsWith('--')) throw new Error(name + ' 后需要填写路径'); return process.argv[i + 1]; };
const workspace = path.resolve(option('--workspace', process.env.DOUYIN_WORKSPACE || path.join(process.cwd(), 'runtime')));
const data = path.join(workspace, 'data');
const profile = path.join(workspace, 'chrome-profile');
const paths = [process.env.COLLECTOR_CHROME_PATH,
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', path.join(homedir(), 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].filter(Boolean);
const chrome = paths.find(p => existsSync(p));
const print = value => console.log(JSON.stringify(value));
async function loadPlaywright() {
  try { return await import('playwright'); }
  catch (e) {
    if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e;
    try { return createRequire(process.execPath)('playwright'); }
    catch { throw new Error('缺少浏览器组件，请让 Agent 在 Skill 文件夹执行 npm install，再继续。'); }
  }
}
async function atomic(name, value) {
  const dest = path.join(data, name), temp = dest + '.' + randomUUID() + '.tmp';
  await writeFile(temp, typeof value === 'string' ? value : JSON.stringify(value, null, 2), 'utf8');
  await rename(temp, dest);
}
function permitted(page) {
  const u = new URL(page.url());
  if (u.protocol !== 'https:' || u.hostname !== 'creator.douyin.com') throw new Error('页面离开抖音创作者后台，已停止采集');
}
let context, ownsLock = false;
const lock = path.join(workspace, '.collector-lock');
const run_id = randomUUID(), started_at = new Date().toISOString();
try {
  if (!['doctor', 'login', 'collect'].includes(command)) {
    console.log('用法：node scripts/collector.mjs doctor|login|collect --workspace <本地工作文件夹>');
  } else if (command === 'doctor') {
    let dependency = false;
    try { await loadPlaywright(); dependency = true; } catch {}
    print({ chrome_available: Boolean(chrome), playwright_available: dependency, workspace, platform: process.platform, node: process.version });
    if (!chrome || !dependency) process.exitCode = 1;
  } else {
    await mkdir(data, { recursive: true });
    try { await mkdir(lock); ownsLock = true; }
    catch (e) { if (e.code === 'EEXIST') throw new Error('已有采集任务在运行，或上次异常中断。请先确认没有运行中的任务；不要同时重复启动。'); throw e; }
    await writeFile(path.join(lock, 'owner.json'), JSON.stringify({ pid: process.pid, run_id, started_at }));
    await atomic('latest.json', { schema_version: 1, status: 'running', run_id, started_at, records: [] });
    await atomic('brief.txt', '本轮正在采集，请勿使用上一次的看板当作本轮结果。');
    if (!chrome) throw new Error('没有找到 Chrome。请先安装 Google Chrome，或由 Agent 设置 COLLECTOR_CHROME_PATH。');
    const { chromium } = await loadPlaywright();
    context = await chromium.launchPersistentContext(profile, { executablePath: chrome, headless: false, timeout: 30000, acceptDownloads: false, viewport: { width: 1440, height: 1000 } });
    const page = context.pages()[0] || await context.newPage();
    const manage = 'https://creator.douyin.com/creator-micro/content/manage';
    await page.goto('https://creator.douyin.com/creator-micro/home', { waitUntil: 'domcontentloaded', timeout: 60000 });
    let accountKey = 'unknown';
    const loginDeadline = Date.now() + (command === 'login' ? 300000 : 20000);
    if (command === 'login') {
      print({ status: 'waiting_login', message: '请在新打开的 Chrome 里扫码登录。这是你的专用窗口，登录状态只保存在这台电脑。完成后程序会自动继续，最多等待5分钟。' });
      await atomic('latest.json', { schema_version: 1, status: 'waiting_login', run_id, started_at, records: [] });
    }
    do {
      const text = await page.locator('body').innerText();
      accountKey = text.match(/抖音号[：:]\s*([\w.-]+)/u)?.[1] || 'unknown';
      if (accountKey !== 'unknown') break;
      await page.waitForTimeout(1000);
    } while (Date.now() < loginDeadline);
    if (accountKey === 'unknown') throw new Error('无法确认登录账号。请运行 login，在专用 Chrome 中扫码；如果已登录，可能是页面结构变化，需要适配。');
    permitted(page);
    await page.goto(manage, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.getByText('内容管理', { exact: true }).first().waitFor({ timeout: 20000 });
    await page.getByText('完播率', { exact: true }).first().waitFor({ timeout: 30000 }).catch(() => { throw new Error('没有找到完播率。可能登录失效、没有可见短视频或后台页面变化；请检查页面，不会用0代替。'); });
    const found = new Map(), errors = [];
    let unchanged = 0, passes = 0;
    for (; passes < 40 && unchanged < 4; passes++) {
      permitted(page);
      const cards = await page.getByText('完播率', { exact: true }).evaluateAll(labels => labels.map(label => {
        for (let el = label.parentElement; el && el !== document.body; el = el.parentElement) {
          const text = el.innerText || '';
          if (/\d{4}年\d{2}月\d{2}日/.test(text) && text.includes('编辑作品')) return (text.match(/(?:^|\n)完播率(?:\n|$)/g) || []).length === 1 ? text : null;
        }
        return null;
      }));
      const before = found.size;
      for (const card of cards) {
        try {
          if (!card) throw new Error('有完播率标签未能归属唯一作品卡片');
          const record = parseCard(card, accountKey);
          found.set(record.video_key, record);
        } catch (e) { if (!errors.includes(e.message)) errors.push(e.message); }
      }
      unchanged = found.size === before ? unchanged + 1 : 0;
      await page.evaluate(() => {
        const elements = [document.scrollingElement, ...document.querySelectorAll('*')].filter(el => el && el.scrollHeight > el.clientHeight + 100 && el.clientHeight > 200);
        for (const el of elements) el.scrollTop += Math.max(600, el.clientHeight * 0.8);
      });
      await page.waitForTimeout(1200);
    }
    const collected_at = new Date().toISOString();
    const records = [...found.values()].map(r => ({ ...r, collected_at, run_id, source_url: manage, source_scope: '内容管理列表展示值，未另设日期筛选' }));
    if (!records.length) throw new Error('本轮没有读到有效视频数据，请检查后台。');
    const result = { schema_version: 1, status: errors.length ? 'partial' : 'success', run_id, started_at, collected_at, account_key: accountKey, coverage: COVERAGE, stop_reason: unchanged >= 4 ? 'no_new_videos_after_4_scrolls' : 'scroll_limit', passes, errors, records };
    // 按批保存，重复调用看板不会再向历史重复追加。
    await mkdir(path.join(data, 'runs'), { recursive: true });
    await writeFile(path.join(data, 'runs', run_id + '.json'), JSON.stringify(result, null, 2));
    await appendFile(path.join(data, 'history.jsonl'), records.map(r => JSON.stringify(r)).join('\n') + '\n');
    await atomic('latest.json', result);
    await atomic('brief.txt', [`抖音完播率：${records.length}条｜${collected_at}`, `状态：${result.status}`, COVERAGE, ...records.map(r => `${r.title}｜${r.published_at}｜播放 ${r.plays_display ?? '未知'}｜完播率 ${r.completion_rate_percent}%`), ...errors].join('\n'));
    print({ status: result.status, count: records.length, collected_at, output: path.join(data, 'latest.json'), coverage: COVERAGE });
    if (errors.length) process.exitCode = 2;
  }
} catch (e) {
  if (ownsLock) {
    await atomic('latest.json', { schema_version: 1, status: 'failed', run_id, started_at, collected_at: new Date().toISOString(), error: e.message, records: [] });
    await atomic('brief.txt', '本轮采集失败，没有新数据：' + e.message);
  }
  console.error(e.message);
  process.exitCode = 1;
} finally {
  try { await context?.close(); }
  finally {
    if (ownsLock && path.dirname(path.resolve(lock)) === workspace && path.basename(lock) === '.collector-lock') await rm(lock, { recursive: true, force: true });
  }
}
