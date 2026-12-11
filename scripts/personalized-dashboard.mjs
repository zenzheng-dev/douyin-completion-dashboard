import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSnapshot, inlineJson, playsApprox, COVERAGE } from './core.mjs';
import { METRICS, normalizeMetrics, readPreferences } from './preferences.mjs';

function metricValue(row, key) {
  if (key === 'completion') return row.completion_rate_percent;
  if (key === 'plays') return playsApprox(row.plays_display);
  const text = String(row.two_second_exit_rate_display ?? '').trim();
  const match = text.match(/^(\d+(?:\.\d+)?)\s*[%％]$/u);
  const value = match ? Number(match[1]) : null;
  return value !== null && value <= 100 ? value : null;
}
function app() {
  const { snapshot, history, metrics, coverage } = JSON.parse(document.getElementById('payload').textContent);
  const rows = snapshot.records;
  const $ = id => document.getElementById(id);
  const format = (value, key) => value === null ? '未取得' : key === 'plays' ? new Intl.NumberFormat('zh-CN',{maximumFractionDigits:0}).format(value) : Number(value.toFixed(2)) + '%';
  const value = (row, key) => {
    if (key === 'completion') return row.completion_rate_percent;
    if (key === 'plays') { const m = String(row.plays_display ?? '').replace(/,/g,'').trim().match(/^(\d+(?:\.\d+)?)\s*(万|亿)?$/); return m ? Number(m[1]) * (m[2] === '亿' ? 1e8 : m[2] === '万' ? 1e4 : 1) : null; }
    const m = String(row.two_second_exit_rate_display ?? '').trim().match(/^(\d+(?:\.\d+)?)\s*[%％]$/); return m && Number(m[1]) <= 100 ? Number(m[1]) : null;
  };
  const labels = { completion:'完播率', plays:'播放量', exit2:'2秒跳出率' };
  const svg = (tag, attrs={}, text) => { const el=document.createElementNS('http://www.w3.org/2000/svg',tag); for(const [k,v] of Object.entries(attrs)) el.setAttribute(k,v); if(text!==undefined) el.textContent=text; return el; };
  $('meta').textContent = '采集时间：' + new Date(snapshot.collected_at).toLocaleString('zh-CN') + ' ｜ 本轮识别 ' + rows.length + ' 条短视频 ｜ 状态：' + snapshot.status;
  $('coverage').textContent = snapshot.coverage || coverage;
  $('errors').textContent = (snapshot.errors || []).join('；');
  $('selected').textContent = '关注指标：' + metrics.map(key => labels[key]).join('、');
  for(const key of metrics) {
    const known = rows.map(row=>value(row,key)).filter(Number.isFinite).sort((a,b)=>a-b);
    const card=document.createElement('article'); card.className='kpi';
    const heading=document.createElement('strong'); heading.textContent=labels[key] + '中位数'; card.append(heading);
    const number=document.createElement('div'); number.className='big'; number.textContent=known.length ? format(known[Math.floor(known.length/2)]*(known.length%2?1:0.5)+(known.length%2?0:known[known.length/2-1]*0.5),key) : '未取得'; card.append(number);
    const note=document.createElement('small'); note.textContent='可用 '+known.length+'/'+rows.length+' 条；'+(key==='plays'?'按后台显示值近似换算':key==='exit2'?'数值越低通常越好':'不同视频时长会影响比较'); card.append(note); $('kpis').append(card);
    const section=document.createElement('section'); section.className='card'; const title=document.createElement('h2'); title.textContent=labels[key]+'排名'; section.append(title);
    const hint=document.createElement('p'); hint.className='muted'; hint.textContent=key==='plays'?'播放量采用后台显示值近似换算。':key==='exit2'?'2秒跳出率越低通常越好。':'完播率是后台内容管理列表显示值。'; section.append(hint);
    const chart=svg('svg',{role:'img','aria-label':labels[key]+'排名'}); section.append(chart); $('charts').append(section);
    const render=()=>{
      const q=$('search').value.toLowerCase(); const sorted=rows.filter(row=>row.title.toLowerCase().includes(q)&&Number.isFinite(value(row,key))).sort((a,b)=>key==='exit2'?value(a,key)-value(b,key):value(b,key)-value(a,key)).slice(0,$('limit').value==='all'?rows.length:15);
      chart.replaceChildren(); chart.setAttribute('viewBox','0 0 900 '+Math.max(65,sorted.length*38+20));
      if(!sorted.length){chart.append(svg('text',{x:10,y:30},'没有可展示的'+labels[key]+'数据'));return;}
      const max=Math.max(1,...sorted.map(row=>value(row,key)));
      sorted.forEach((row,i)=>{const y=15+i*38; const name=svg('text',{x:0,y:y+16,class:'label'},row.title.slice(0,20)); name.append(svg('title',{},row.title)); chart.append(name); chart.append(svg('rect',{x:300,y,width:Math.max(2,value(row,key)/max*480),height:22,rx:4,fill:key==='exit2'?'#d2714e':'#187c70'})); chart.append(svg('text',{x:305+value(row,key)/max*480,y:y+16,class:'label'},format(value(row,key),key)));});
    }; $('search').addEventListener('input',render); $('limit').addEventListener('change',render); render();
  }
  const columns=['视频文案','发布时间',...metrics.map(key=>labels[key])]; const head=document.createElement('tr'); columns.forEach(label=>{const th=document.createElement('th');th.textContent=label;head.append(th);});$('thead').append(head);
  const renderTable=()=>{ $('tbody').replaceChildren(); const q=$('search').value.toLowerCase(); for(const row of rows.filter(row=>row.title.toLowerCase().includes(q))){const tr=document.createElement('tr'); [row.title,row.published_at,...metrics.map(key=>format(value(row,key),key))].forEach(text=>{const td=document.createElement('td');td.textContent=text;tr.append(td);});$('tbody').append(tr);} };
  $('search').addEventListener('input',renderTable);renderTable();
  rows.forEach((row,i)=>{const o=document.createElement('option');o.value=String(i);o.textContent=row.title.slice(0,35);$('video').append(o);});
  const renderTrend=()=>{const row=rows[Number($('video').value)];$('trends').replaceChildren();for(const key of metrics){const section=document.createElement('div');const heading=document.createElement('h3');heading.textContent=labels[key];section.append(heading); const matching=history.filter(p=>p.account_key===row.account_key&&row.account_key&&row.account_key!=='unknown'&&p.title===row.title&&p.published_at===row.published_at&&p.source_scope===row.source_scope&&Number.isFinite(Date.parse(p.collected_at))&&Number.isFinite(value(p,key))); const points=[...new Map([...matching,row].filter(p=>Number.isFinite(value(p,key))).map(p=>[p.collected_at,p])).values()].sort((a,b)=>Date.parse(a.collected_at)-Date.parse(b.collected_at)); if(points.length<2){const p=document.createElement('p');p.className='muted';p.textContent='暂无同一账号、同一视频、同一统计范围的两次有效记录。';section.append(p);}else{const table=document.createElement('table');points.forEach(p=>{const tr=document.createElement('tr');[new Date(p.collected_at).toLocaleString('zh-CN'),format(value(p,key),key)].forEach(text=>{const td=document.createElement('td');td.textContent=text;tr.append(td);});table.append(tr);});section.append(table);} $('trends').append(section);} };$('video').addEventListener('change',renderTrend);renderTrend();
}

export function renderPersonalizedHtml(snapshot, history=[], selected=['completion']) {
  validateSnapshot(snapshot);
  const metrics=normalizeMetrics(selected);
  const safeHistory=history.filter(row=>row&&typeof row.title==='string'&&typeof row.published_at==='string'&&typeof row.collected_at==='string');
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>抖音短视频数据看板</title><style>*{box-sizing:border-box}body{margin:0;background:#f5f6f8;color:#1f2937;font:15px/1.6 system-ui,"Microsoft YaHei",sans-serif}main{max-width:1150px;margin:auto;padding:28px 18px}h1{margin:0 0 8px}h2{font-size:19px;margin:0 0 5px}.muted,small{color:#667085;font-size:13px}.notice{background:#fff8ec;border:1px solid #eed6b1;border-radius:10px;padding:14px;margin:18px 0}.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:14px}.card,.kpi{background:#fff;border:1px solid #e2e7ed;border-radius:14px;padding:20px;margin:0 0 16px}.big{font-size:30px;color:#116d63;font-weight:700}input,select{font:inherit;border:1px solid #cfd7df;border-radius:8px;padding:8px;max-width:100%}.controls{display:flex;gap:10px;flex-wrap:wrap;margin:18px 0}input{flex:1;min-width:180px}svg{width:100%;height:auto}.label{font:13px system-ui;fill:#253449}.scroll{overflow:auto}table{width:100%;border-collapse:collapse;font-size:13px}th,td{padding:10px;border-bottom:1px solid #edf0f3;text-align:left}td:first-child{min-width:190px;overflow-wrap:anywhere}#errors{color:#a43a23}@media(max-width:650px){main{padding:18px 10px}.card,.kpi{padding:14px}}</style><main><div class="muted">CREATOR METRICS · 本地数据</div><h1>抖音短视频数据看板</h1><p id="meta" class="muted"></p><div class="notice"><div id="selected"></div><div id="coverage"></div><div id="errors"></div></div><div id="kpis" class="kpis"></div><div class="controls"><input id="search" aria-label="搜索视频文案" placeholder="搜索视频文案或话题"><select id="limit" aria-label="排名条数"><option value="15">前15条</option><option value="all">全部</option></select></div><div id="charts"></div><section class="card"><h2>同一视频的历史变化</h2><select id="video" aria-label="选择视频"></select><div id="trends" class="scroll"></div></section><section class="card"><h2>视频明细</h2><div class="scroll"><table><thead id="thead"></thead><tbody id="tbody"></tbody></table></div></section><p class="muted">这是采集时点的离线快照，重新采集后才会更新；指标为空时显示“未取得”。数据不会由此看板上传。</p></main><script type="application/json" id="payload">${inlineJson({snapshot,history:safeHistory,metrics,coverage:COVERAGE})}</script><script>(${app.toString()})();</script></html>`;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const arg=name=>{const i=process.argv.indexOf(name);return i<0?undefined:process.argv[i+1];};
  const workspace=path.resolve(arg('--workspace')||process.env.DOUYIN_WORKSPACE||path.join(process.cwd(),'runtime'));
  const input=path.resolve(arg('--input')||path.join(workspace,'data/latest.json'));
  const output=path.resolve(arg('--output')||path.join(workspace,'dashboard/index.html'));
  await mkdir(path.dirname(output),{recursive:true});
  try{
    const preference=arg('--metrics')?{metrics:normalizeMetrics(arg('--metrics')),confirmed:true}:await readPreferences(workspace);
    if(!preference.confirmed) throw new Error('尚未确认关注指标。请先让用户选择，再用 preferences.mjs set 保存。');
    const snapshot=JSON.parse(await readFile(input,'utf8'));
    let history=[];try{history=(await readFile(path.join(path.dirname(input),'history.jsonl'),'utf8')).split('\n').filter(Boolean).map(JSON.parse);}catch(e){if(e.code!=='ENOENT')throw new Error('历史文件不可读或损坏');}
    await writeFile(output+'.tmp',renderPersonalizedHtml(snapshot,history,preference.metrics),'utf8');await rename(output+'.tmp',output);
    console.log(JSON.stringify({status:'success',dashboard:output,metrics:preference.metrics,count:snapshot.records.length}));
  }catch(e){await writeFile(output,'<!doctype html><meta charset="utf-8"><h1>本轮没有生成有效看板</h1><p>请检查采集状态或指标选择。</p>');console.error(e.message);process.exitCode=1;}
}
