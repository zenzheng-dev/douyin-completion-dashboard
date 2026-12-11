import test from 'node:test';
import assert from 'node:assert/strict';
import { percentage, playsApprox, parseCard, validateSnapshot } from '../scripts/core.mjs';
import { renderHtml } from '../scripts/dashboard.mjs';

const card = '置顶\n01:06\n#示例视频\n编辑作品\n设置权限\n2026年12月01日 12:30\n播放\n1.2万\n完播率\n3.3%\n2秒跳出率\n20.1%';
test('完播率保留百分数口径，0有效，异常值拒绝', () => {
  assert.equal(percentage('3.3%'), 3.3); assert.equal(percentage('0%'), 0);
  for (const value of ['101%', '-1%', '-', '3.3', 'NaN%']) assert.throws(() => percentage(value));
});
test('显示播放量按万亿换算，缺失不当成0', () => {
  assert.equal(playsApprox('1.2万'), 12000); assert.equal(playsApprox('0'), 0); assert.equal(playsApprox('-'), null);
});
test('卡片解析与账号隔离，多个作品不混合', () => {
  const r = parseCard(card, 'demo-a'); assert.equal(r.title, '#示例视频'); assert.equal(r.completion_rate_percent, 3.3);
  assert.notEqual(r.video_key, parseCard(card, 'demo-b').video_key);
  assert.throws(() => parseCard(card + '\n' + card)); assert.throws(() => parseCard(card.replace('3.3%', '-')));
});
test('失败和重复数据不能渲染为正常看板', () => {
  const r = parseCard(card); const s = { status: 'success', collected_at: '2026-12-10T00:00:00Z', records: [r] };
  assert.equal(validateSnapshot(s), s); assert.throws(() => validateSnapshot({ ...s, status: 'failed' }));
  assert.throws(() => validateSnapshot({ ...s, records: [r, r] }));
});
test('视频文案不能注入HTML脚本，无远程CDN', () => {
  const r = { ...parseCard(card), title: '</script><img src=x onerror=alert(1)>' };
  const html = renderHtml({ status: 'success', collected_at: '2026-12-10T00:00:00Z', records: [r] });
  assert.ok(!html.includes(r.title)); assert.ok(html.includes('\\u003c/script>')); assert.ok(!html.includes('https://cdn'));
});
