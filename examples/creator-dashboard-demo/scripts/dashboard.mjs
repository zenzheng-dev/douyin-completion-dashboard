import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COVERAGE, validateSnapshot, inlineJson } from './core.mjs';

function browserApp() {
  const payload = JSON.parse(document.getElementById('payload').textContent);
  const rows = payload.snapshot.records;
  const $ = id => document.getElementById(id);
  const pct = n => Number(n.toFixed(2)) + '%';
  const parsePlay = text => { const m = String(text ?? '').replace(/,/g, '').trim().match(/^(\d+(?:\.\d+)?)\s*(万|亿)?$/); return m ? Number(m[1]) * (m[2] === '亿' ? 1e8 : m[2] === '万' ? 1e4 : 1) : null; };
  const date = r => r.published_at.replace(/年|月/g, '-').replace('日', '');
  const label = r => r.title.length > 25 ? r.title.slice(0, 25) + '…' : r.title;
  const sortedRates = rows.map(r => r.completion_rate_percent).sort((a, b) => a - b);
  const middle = Math.floor(sortedRates.length / 2);
  const median = sortedRates.length % 2 ? sortedRates[middle] : (sortedRates[middle - 1] + sortedRates[middle]) / 2;
  $('meta').textContent = '采集时间：' + new Date(payload.snapshot.collected_at).toLocaleString('zh-CN') + ' ｜ 状态：' + payload.snapshot.status;
  $('coverage').textContent = payload.snapshot.coverage || payload.defaultCoverage;
  $('count').textContent = rows.length;
  $('median').textContent = pct(median);
  $('maximum').textContent = pct(Math.max(...sortedRates));
  $('errors').textContent = (payload.snapshot.errors || []).join('；');
  for (const [i, r] of rows.entries()) { const o = document.createElement('option'); o.value = String(i); o.textContent = label(r) + ' · ' + date(r); $('video').append(o); }
  const svgNode = (tag, attrs = {}, text) => { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); if (text !== undefined) el.textContent = text; return el; };
  function scatter(list) {
    const svg = $('scatter'); svg.replaceChildren();
    const known = list.map(r => ({ r, x: parsePlay(r.plays_display) })).filter(p => p.x !== null);
    if (!known.length) { svg.append(svgNode('text', { x: 30, y: 60 }, '没有可解析的播放量数据')); return; }
    const maxX = Math.max(1, ...known.map(p => Math.log10(p.x + 1)));
    const maxY = Math.max(1, ...known.map(p => p.r.completion_rate_percent)) * 1.1;
    svg.append(svgNode('path', { d: 'M55 20 V285 H680', fill: 'none', stroke: '#a0a8b3' }));
    for (let i = 0; i <= 4; i++) {
      const y = 285 - i / 4 * 250;
      svg.append(svgNode('text', { x: 48, y: y + 4, 'text-anchor': 'end', class: 'axis' }, pct(i / 4 * maxY)));
      svg.append(svgNode('line', { x1: 55, x2: 680, y1: y, y2: y, stroke: '#eef1f5' }));
    }
    for (let i = 0; i <= Math.ceil(maxX); i++) {
      const x = 55 + i / maxX * 600;
      if (x <= 680) svg.append(svgNode('text', { x, y: 305, 'text-anchor': 'middle', class: 'axis' }, String(Math.round(10 ** i - 1))));
    }
    for (const p of known) {
      const circle = svgNode('circle', { cx: 55 + Math.log10(p.x + 1) / maxX * 600, cy: 285 - p.r.completion_rate_percent / maxY * 250, r: 6, fill: '#187c70', opacity: '.75' });
      circle.append(svgNode('title', {}, p.r.title + '\n播放量：' + p.r.plays_display + '\n完播率：' + pct(p.r.completion_rate_percent))); svg.append(circle);
    }
  }
  function render() {
    const query = $('search').value.toLowerCase();
    const list = rows.filter(r => r.title.toLowerCase().includes(query)).sort((a, b) => $('sort').value === 'rate' ? b.completion_rate_percent - a.completion_rate_percent : date(b).localeCompare(date(a)));
    $('visible').textContent = '当前显示 ' + list.length + ' 条';
    const tbody = $('table'); tbody.replaceChildren();
    for (const r of list) {
      const tr = document.createElement('tr');
      for (const value of [r.title, r.published_at, r.plays_display ?? '未知', pct(r.completion_rate_percent), r.two_second_exit_rate_display ?? '未知']) { const td = document.createElement('td'); td.textContent = value; tr.append(td); }
      tbody.append(tr);
    }
    const bars = $('bars'); bars.replaceChildren();
    const limit = $('limit').value === 'all' ? list.length : 15;
    const selected = list.slice(0, limit);
    const max = Math.max(1, ...list.map(r => r.completion_rate_percent));
    bars.setAttribute('viewBox', '0 0 1000 ' + Math.max(70, selected.length * 40 + 30));
    for (const [i, r] of selected.entries()) {
      const y = 20 + i * 40;
      const title = svgNode('text', { x: 0, y: y + 14, class: 'chart-label' }, label(r)); title.append(svgNode('title', {}, r.title + ' · ' + r.published_at)); bars.append(title);
      bars.append(svgNode('rect', { x: 360, y, width: r.completion_rate_percent / max * 540, height: 22, rx: 4, fill: '#187c70' }));
      bars.append(svgNode('text', { x: 365 + r.completion_rate_percent / max * 540, y: y + 16, class: 'chart-label' }, pct(r.completion_rate_percent)));
    }
    scatter(list);
  }
  function trend() {
    const r = rows[Number($('video').value)];
    const history = payload.history.filter(p => r.account_key && r.account_key !== 'unknown' && p.account_key === r.account_key && p.title === r.title && p.published_at === r.published_at && p.source_scope === r.source_scope && Number.isFinite(p.completion_rate_percent) && Number.isFinite(Date.parse(p.collected_at)));
    history.push(r);
    const points = [...new Map(history.map(p => [p.collected_at, p])).values()].sort((a, b) => Date.parse(a.collected_at) - Date.parse(b.collected_at));
    const box = $('trend'); box.replaceChildren();
    if (points.length < 2) { box.textContent = '暂无历史趋势。需要同一账号、同一视频、同一统计范围的两次不同采集记录。'; return; }
    const table = document.createElement('table');
    for (const p of points) { const tr = document.createElement('tr'); for (const value of [new Date(p.collected_at).toLocaleString('zh-CN'), pct(p.completion_rate_percent)]) { const td = document.createElement('td'); td.textContent = value; tr.append(td); } table.append(tr); }
    box.append(table);
    const svg = svgNode('svg', { viewBox: '0 0 700 220', role: 'img', 'aria-label': '所选视频完播率随采集时间变化' });
    const start = Date.parse(points[0].collected_at), span = Date.parse(points.at(-1).collected_at) - start;
    const max = Math.max(1, ...points.map(p => p.completion_rate_percent));
    svg.append(svgNode('path', { d: 'M30 10 V185 H680', stroke: '#aaa', fill: 'none' }));
    const coords = points.map(p => [30 + (Date.parse(p.collected_at) - start) / span * 630, 185 - p.completion_rate_percent / max * 150]);
    svg.append(svgNode('polyline', { points: coords.map(c => c.join(',')).join(' '), fill: 'none', stroke: '#187c70', 'stroke-width': 3 }));
    for (const [i, c] of coords.entries()) { const dot = svgNode('circle', { cx: c[0], cy: c[1], r: 5, fill: '#187c70' }); dot.append(svgNode('title', {}, points[i].collected_at + '：' + pct(points[i].completion_rate_percent))); svg.append(dot); }
    svg.append(svgNode('text', { x: 30, y: 210, class: 'axis' }, new Date(start).toLocaleString('zh-CN')));
    svg.append(svgNode('text', { x: 680, y: 210, class: 'axis', 'text-anchor': 'end' }, new Date(start + span).toLocaleString('zh-CN')));
    box.prepend(svg);
  }
  $('search').addEventListener('input', render); $('sort').addEventListener('change', render); $('limit').addEventListener('change', render); $('video').addEventListener('change', trend);
  render(); trend();
}

export function renderHtml(snapshot, history = []) {
  validateSnapshot(snapshot);
  const safeHistory = history.filter(r => typeof r.title === 'string' && typeof r.published_at === 'string' && typeof r.completion_rate_percent === 'number' && r.completion_rate_percent >= 0 && r.completion_rate_percent <= 100);
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>抖音完播率看板</title>
<style>*{box-sizing:border-box}body{margin:0;background:#f5f6f8;color:#1f2937;font:15px/1.65 system-ui,"Microsoft YaHei",sans-serif}main{max-width:1180px;margin:auto;padding:32px 24px}h1{margin:0;font-size:30px}h2{font-size:18px;margin:0 0 8px}.muted,.hint{color:#667085;font-size:13px}.notice{background:#fff8ec;border:1px solid #eed6b1;padding:14px;border-radius:10px;margin:18px 0}.kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}.card,.kpi{background:white;border:1px solid #e2e7ed;border-radius:14px;padding:22px;margin-bottom:18px}.value{font-size:32px;font-weight:650;color:#116d63}.controls{display:flex;gap:12px;flex-wrap:wrap;margin:15px 0}input,select{font:inherit;border:1px solid #cfd7df;border-radius:8px;padding:9px;max-width:100%}input{min-width:240px;flex:1}svg{width:100%;height:auto}.chart-label{font:13px system-ui;fill:#253449}.axis{font:12px system-ui;fill:#667085}.scroll{overflow:auto}table{width:100%;border-collapse:collapse;font-size:13px}th,td{padding:12px 10px;border-bottom:1px solid #edf0f3;text-align:left;vertical-align:top}th{white-space:nowrap}td:first-child{min-width:220px;max-width:500px;overflow-wrap:anywhere}#errors{color:#a43a23}footer{color:#667085;font-size:13px;margin:20px 0}@media(max-width:650px){main{padding:20px 12px}.card{padding:16px}.kpis{gap:8px}.kpi{padding:12px}.value{font-size:24px}.chart-label{font-size:14px}h1{font-size:25px}}</style>
<main><div class="muted">CREATOR METRICS · 本地数据</div><h1>抖音短视频完播率</h1><div id="meta" class="muted"></div><div class="notice"><span id="coverage"></span><div id="errors"></div></div>
<div class="kpis"><div class="kpi">本轮视频数<div id="count" class="value"></div></div><div class="kpi">完播率中位数<div id="median" class="value"></div></div><div class="kpi">最高完播率<div id="maximum" class="value"></div></div></div>
<div class="controls"><input id="search" aria-label="搜索视频文案" placeholder="搜索视频文案或话题"><select id="sort" aria-label="排序"><option value="rate">按完播率降序</option><option value="date">按发布时间倒序</option></select><select id="limit" aria-label="图表条数"><option value="15">图表前15条</option><option value="all">图表全部</option></select></div><p id="visible" class="muted"></p>
<section class="card"><h2>视频完播率</h2><p class="hint">与后台同一口径的列表展示值。标签为原始文案，悬停可看全文；文案不等于独立视频标题。</p><svg id="bars" role="img" aria-label="视频完播率条形图"></svg></section>
<section class="card"><h2>播放量与完播率</h2><p class="hint">横轴：播放量（对数刻度，按后台显示值近似换算）；纵轴：完播率。悬停可看视频信息，相关性不能说明因果。</p><svg id="scatter" viewBox="0 0 720 330" role="img" aria-label="播放量与完播率散点图"></svg></section>
<section class="card"><h2>同一视频的历史变化</h2><select id="video" aria-label="选择视频"></select><div id="trend" class="scroll"></div></section>
<section class="card"><h2>视频明细</h2><div class="scroll"><table><thead><tr><th>后台原始文案</th><th>发布时间</th><th>播放量（显示值）</th><th>完播率</th><th>2秒跳出率</th></tr></thead><tbody id="table"></tbody></table></div></section>
<footer>本文件是采集时点的离线快照，不会自动刷新。重新采集并生成后才会更新；不同视频的时长和发布年龄会影响比较。数据未通过本看板上传。</footer></main>
<script type="application/json" id="payload">${inlineJson({ snapshot, history: safeHistory, defaultCoverage: COVERAGE })}</script><script>(${browserApp.toString()})();</script></html>`;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = name => { const i = process.argv.indexOf(name); if (i < 0) return undefined; if (!process.argv[i + 1] || process.argv[i + 1].startsWith('--')) throw new Error(name + ' 参数缺失'); return process.argv[i + 1]; };
  const workspace = path.resolve(arg('--workspace') || process.env.DOUYIN_WORKSPACE || path.join(process.cwd(), 'runtime'));
  const input = path.resolve(arg('--input') || path.join(workspace, 'data/latest.json'));
  const output = path.resolve(arg('--output') || path.join(workspace, 'dashboard/index.html'));
  await mkdir(path.dirname(output), { recursive: true });
  try {
    const snapshot = JSON.parse(await readFile(input, 'utf8'));
    let history = [];
    try { history = (await readFile(path.join(path.dirname(input), 'history.jsonl'), 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line)); }
    catch (e) { if (e.code !== 'ENOENT') throw new Error('历史文件不可读或损坏，请先核对，未生成看板'); }
    await writeFile(output + '.tmp', renderHtml(snapshot, history), 'utf8');
    await rename(output + '.tmp', output);
    console.log(JSON.stringify({ status: 'success', count: snapshot.records.length, collected_at: snapshot.collected_at, dashboard: output }));
  } catch (e) {
    await writeFile(output, '<!doctype html><meta charset="utf-8"><title>本轮无可用看板</title><h1>本轮没有生成有效看板</h1><p>请查看采集状态或历史文件。上次看板已替换，避免被当成新数据。</p>');
    console.error(e.message); process.exitCode = 1;
  }
}
