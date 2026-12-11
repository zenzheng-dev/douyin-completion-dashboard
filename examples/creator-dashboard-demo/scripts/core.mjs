import { createHash } from 'node:crypto';

export const COVERAGE = '仅含本次已加载并识别的短视频；不保证覆盖账号全部作品，不含无完播率的图文。';
export function percentage(value) {
  const match = String(value).trim().match(/^(\d+(?:\.\d+)?)\s*[%％]$/u);
  if (!match || Number(match[1]) > 100) throw new Error('完播率不是有效的 0–100% 数值');
  return Number(match[1]);
}
export function playsApprox(value) {
  const m = String(value ?? '').trim().replace(/,/g, '').match(/^(\d+(?:\.\d+)?)\s*(万|亿)?$/u);
  return m ? Number(m[1]) * (m[2] === '亿' ? 1e8 : m[2] === '万' ? 1e4 : 1) : null;
}
export function parseCard(text, accountKey = 'unknown') {
  text = text.replace(/\r/g, '');
  const rate = text.match(/(?:^|\n)完播率\s*\n\s*(\d+(?:\.\d+)?[%％])(?:\n|$)/u);
  const dates = text.match(/\d{4}年\d{2}月\d{2}日\s+\d{2}:\d{2}/gu) || [];
  if (!rate || dates.length !== 1 || (text.match(/(?:^|\n)完播率(?:\n|$)/gu) || []).length !== 1) throw new Error('作品卡片字段缺失或包含多条视频');
  const title = text.split('编辑作品')[0].split('\n').map(s => s.trim()).filter(s => s && s !== '置顶' && !/^\d{2}:\d{2}$/.test(s)).join(' ');
  if (!text.includes('编辑作品') || !title) throw new Error('作品文案无法识别');
  const metric = name => text.match(new RegExp('(?:^|\\n)' + name + '\\s*\\n\\s*([^\\n]+)'))?.[1]?.trim() ?? null;
  const published_at = dates[0].replace(/\s+/g, ' ');
  const video_key = createHash('sha256').update(accountKey + '|' + published_at + '|' + title).digest('hex').slice(0, 24);
  return { video_key, account_key: accountKey, title, published_at, completion_rate_percent: percentage(rate[1]), plays_display: metric('播放'), two_second_exit_rate_display: metric('2秒跳出率') };
}
export function validateSnapshot(snapshot) {
  if (!['success', 'partial'].includes(snapshot.status)) throw new Error('本轮采集没有成功，不能生成正常看板');
  if (!Number.isFinite(Date.parse(snapshot.collected_at))) throw new Error('缺少有效采集时间');
  if (!Array.isArray(snapshot.records) || !snapshot.records.length) throw new Error('本轮没有视频数据');
  const keys = new Set();
  for (const r of snapshot.records) {
    if (typeof r.title !== 'string' || typeof r.published_at !== 'string' || !r.title.trim() || !r.published_at.trim() || typeof r.completion_rate_percent !== 'number' || !Number.isFinite(r.completion_rate_percent) || r.completion_rate_percent < 0 || r.completion_rate_percent > 100) throw new Error('记录格式无效');
    const key = (r.account_key || 'unknown') + '|' + r.published_at + '|' + r.title;
    if (keys.has(key)) throw new Error('同一轮包含重复视频，请先核对');
    keys.add(key);
  }
  return snapshot;
}
export function inlineJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}
