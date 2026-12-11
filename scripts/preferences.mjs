import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const METRICS = {
  completion: { label: '完播率', field: 'completion_rate_percent', unit: '%', reason: '先看内容是否让观众看到最后' },
  plays: { label: '播放量', field: 'plays_display', unit: '次', reason: '了解内容触达了多少人；后台显示值可能经过四舍五入' },
  exit2: { label: '2秒跳出率', field: 'two_second_exit_rate_display', unit: '%', reason: '观察开头是否留住观众；越低通常越好' },
};
export const DEFAULT_METRICS = ['completion'];
export function normalizeMetrics(values) {
  const items = Array.isArray(values) ? values : String(values).split(',');
  const selected = [...new Set(items.map(v => String(v).trim()))];
  if (!selected.length || selected.some(v => !Object.hasOwn(METRICS, v))) throw new Error('指标仅支持 completion、plays、exit2；可用逗号多选');
  return selected;
}
export async function readPreferences(workspace) {
  const file = path.join(workspace, 'data', 'metric-preferences.json');
  try {
    const saved = JSON.parse(await readFile(file, 'utf8'));
    return { metrics: normalizeMetrics(saved.metrics), confirmed: saved.confirmed === true };
  } catch (error) {
    if (error.code === 'ENOENT') return { metrics: DEFAULT_METRICS, confirmed: false };
    throw new Error('指标偏好文件无效，请让用户重新选择，不要猜测：' + error.message);
  }
}
export async function savePreferences(workspace, metrics) {
  const file = path.join(workspace, 'data', 'metric-preferences.json');
  await mkdir(path.dirname(file), { recursive: true });
  const value = { schema_version: 1, metrics: normalizeMetrics(metrics), confirmed: true };
  const temporary = file + '.tmp';
  await writeFile(temporary, JSON.stringify(value, null, 2), 'utf8');
  await rename(temporary, file);
  return value;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--workspace');
  const workspace = path.resolve(at >= 0 ? process.argv[at + 1] : process.env.DOUYIN_WORKSPACE || path.join(process.cwd(), 'runtime'));
  if (process.argv[2] === 'show') console.log(JSON.stringify(await readPreferences(workspace)));
  else if (process.argv[2] === 'set') {
    const selected = process.argv.indexOf('--metrics');
    if (selected < 0 || !process.argv[selected + 1]) throw new Error('请指定 --metrics completion,plays,exit2');
    console.log(JSON.stringify(await savePreferences(workspace, process.argv[selected + 1])));
  } else console.log('用法：node scripts/preferences.mjs show|set --workspace <目录> [--metrics completion,plays,exit2]');
}
