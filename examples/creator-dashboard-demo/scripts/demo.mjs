import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { renderHtml } from './dashboard.mjs';

const i = process.argv.indexOf('--output');
if (i >= 0 && (!process.argv[i + 1] || process.argv[i + 1].startsWith('--'))) throw new Error('--output 后需要填写输出文件位置');
const output = path.resolve(i >= 0 ? process.argv[i + 1] : 'demo-output/短视频看板体验.html');
const common = { account_key: 'fictional-demo-account', source_scope: 'fictional-demo', collected_at: '2026-01-08T04:00:00Z' };
const records = [
  { title: '虚构示例A：开头直接展示结果', published_at: '2026年01月01日 12:00', plays_display: '1.2万', completion_rate_percent: 18.4, two_second_exit_rate_display: '21.2%' },
  { title: '虚构示例B：回答一个常见问题', published_at: '2026年01月02日 12:00', plays_display: '2800', completion_rate_percent: 26.7, two_second_exit_rate_display: '16.5%' },
  { title: '虚构示例C：分享制作过程', published_at: '2026年01月03日 12:00', plays_display: '5600', completion_rate_percent: 15.2, two_second_exit_rate_display: '24.3%' },
  { title: '虚构示例D：三步使用方法', published_at: '2026年01月04日 12:00', plays_display: '1.8万', completion_rate_percent: 22.6, two_second_exit_rate_display: '19.7%' },
  { title: '虚构示例E：讲述一段小故事', published_at: '2026年01月05日 12:00', plays_display: '920', completion_rate_percent: 11.8, two_second_exit_rate_display: '32.1%' },
  { title: '虚构示例F：对比两种做法', published_at: '2026年01月06日 12:00', plays_display: '7400', completion_rate_percent: 24.1, two_second_exit_rate_display: '17.8%' }
].map(r => ({ ...common, ...r }));
const history = [
  { ...records[0], collected_at: '2026-01-06T04:00:00Z', completion_rate_percent: 16.2 },
  { ...records[0], collected_at: '2026-01-07T04:00:00Z', completion_rate_percent: 17.5 }
];
let html = renderHtml({ status: 'success', collected_at: common.collected_at, coverage: '演示模式：全部视频、指标和历史变化均为虚构，不代表你的账号。没有登录抖音，没有采集真实数据。', records }, history);
if (!html.includes('<h1>抖音短视频完播率</h1>')) throw new Error('看板模板已变化，需要适配演示标识');
html = html.replace('<title>抖音完播率看板</title>', '<title>短视频看板体验 · 全部为虚构数据</title>')
  .replace('<h1>抖音短视频完播率</h1>', '<h1>短视频看板体验 · 虚构示例</h1>')
  .replace('CREATOR METRICS · 本地数据', 'DEMO · 全部为虚构示例')
  .replace('采集时间：', '演示时间点：')
  .replace('本轮视频数', '示例视频数')
  .replace('与后台同一口径的列表展示值。标签为原始文案，悬停可看全文；文案不等于独立视频标题。', '以下是虚构的视频名称和指标，仅用于体验图表。悬停可看全文。')
  .replace('按后台显示值近似换算', '虚构演示值')
  .replace('本文件是采集时点的离线快照，不会自动刷新。重新采集并生成后才会更新；不同视频的时长和发布年龄会影响比较。数据未通过本看板上传。', '这是离线功能体验，全部内容均为虚构，不是你的账号报告。示例趋势不说明任何真实视频表现。文件没有联网请求或数据上传。');
await mkdir(path.dirname(output), { recursive: true });
await writeFile(output, html, 'utf8');
console.log(JSON.stringify({ status: 'success', mode: 'fictional_demo', count: records.length, output }));
