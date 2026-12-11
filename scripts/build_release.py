"""按白名单打包；不递归拷贝工作目录。Python 3 标准库，无第三方依赖。"""
from pathlib import Path
import argparse
import hashlib
import json
import re
import zipfile

ROOT = Path(__file__).resolve().parent.parent
FILES = [
    'SKILL.md', 'README.md', 'LICENSE', '.gitignore', 'package.json',
    'scripts/core.mjs', 'scripts/collector.mjs', 'scripts/dashboard.mjs', 'scripts/personalized-dashboard.mjs', 'scripts/preferences.mjs',
    'scripts/build_release.py', 'references/data-contract.md',
    'docs/release.md', 'tests/core.test.mjs', 'tests/browser.test.mjs',
    'examples/creator-dashboard-demo/SKILL.md', 'examples/creator-dashboard-demo/README.md',
    'examples/creator-dashboard-demo/.gitignore', 'examples/creator-dashboard-demo/LICENSE',
    'examples/creator-dashboard-demo/scripts/core.mjs', 'examples/creator-dashboard-demo/scripts/dashboard.mjs',
    'examples/creator-dashboard-demo/scripts/demo.mjs',
]

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--output-dir', required=True)
    parser.add_argument('--author', required=True, help='实际对外展示的作者名')
    args = parser.parse_args()
    if not args.author.strip():
        raise SystemExit('作者不能为空')
    output = Path(args.output_dir).resolve()
    output.mkdir(parents=True, exist_ok=True)
    source = {name: (ROOT / name).read_bytes() for name in FILES}
    # 邮箱、个人目录与凭据特征只报告文件名，不打印命中内容。
    patterns = [rb'(?i)[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}',
                rb'(?i)[A-Z]:[\\/]Users[\\/]', rb'(?i)gh[pousr]_[A-Za-z0-9]{20,}',
                rb'(?i)github_pat_[A-Za-z0-9_]{20,}', rb'(?i)-----' + rb'BEGIN .*PRIVATE KEY-----',
                rb'(?i)(?:sessionid|sid_guard|passport_csrf_token)\s*[=:]\s*["\x27][^"\x27]{8,}']
    hits = [name for name, data in source.items() if any(re.search(p, data) for p in patterns)]
    if hits:
        raise SystemExit('敏感信息特征检查未通过：' + ', '.join(hits))
    required = ['name', 'description']
    skill = source['SKILL.md'].decode('utf-8')
    for field in required:
        if not re.search(r'^' + field + r':\s*\S', skill, re.M):
            raise SystemExit('缺少 Skill 字段：' + field)
    market_fields = {
        'display_name': '抖音完播率看板', 'display_name_en': 'Douyin Completion Dashboard',
        'description_zh': '给抖音个体创作者使用的短视频数据看板。先询问并推荐关注指标，由用户选择完播率、播放量或2秒跳出率；通过本机 Chrome 读取本人账号后台可见数据，保存偏好与历史，生成个性化离线看板。首次使用需扫码登录和本地桌面 Agent。',
        'description_en': 'A short-video analytics dashboard for individual Douyin creators. It reads visible completion metrics from your own creator account in local Chrome, keeps history on your computer, and builds an interactive offline dashboard. QR sign-in may be required. A local desktop-capable agent is required; a cloud-only agent cannot access Chrome on your computer.',
        'version': '0.2.0', 'author': args.author,
        'examples_zh': ['帮我选关注指标，再生成抖音数据看板', '我想改成关注播放量和2秒跳出率'],
        'examples_en': ['Update my Douyin completion dashboard', 'Guide me through QR sign-in'],
    }
    yaml_lines = []
    for key, value in market_fields.items():
        if isinstance(value, list):
            yaml_lines.append(key + ':')
            yaml_lines.extend('  - ' + json.dumps(item, ensure_ascii=False) for item in value)
        else:
            yaml_lines.append(key + ': ' + json.dumps(value, ensure_ascii=False))
    yaml = '\n'.join(yaml_lines) + '\n'
    first, front, body = skill.split('---', 2)
    market_skill = ('---' + front.rstrip() + '\n' + yaml + '---' + body).encode('utf-8')
    outputs = []
    for name, market in [('douyin-completion-dashboard-source-0.2.0.zip', False), ('douyin-completion-dashboard-workbuddy-0.2.0.zip', True)]:
        dest = output / name
        selected = FILES if not market else [x for x in FILES if x in ['SKILL.md', 'LICENSE', 'package.json', 'references/data-contract.md'] or x.startswith('scripts/') and x.endswith('.mjs')]
        with zipfile.ZipFile(dest, 'w', zipfile.ZIP_DEFLATED) as archive:
            for item in selected:
                data = market_skill if market and item == 'SKILL.md' else source[item]
                archive.writestr(item, data)
        with zipfile.ZipFile(dest) as archive:
            assert sorted(archive.namelist()) == sorted(selected)
            assert all(not n.startswith(('runtime/', 'data/', 'chrome-profile/', 'node_modules/')) for n in archive.namelist())
            for item in archive.namelist():
                if any(re.search(p, archive.read(item)) for p in patterns):
                    raise SystemExit('ZIP内容检查未通过：' + item)
        outputs.append({'file': name, 'size_bytes': dest.stat().st_size, 'sha256': hashlib.sha256(dest.read_bytes()).hexdigest(), 'files': selected})
    report = {'status': 'passed', 'method': 'explicit-allowlist-and-text-pattern-scan', 'author': args.author, 'files_scanned': len(FILES), 'archives': outputs, 'scope': '不包含原始会话、真实账号数据、用户目录、浏览器配置或依赖目录；模式扫描不能证明不存在所有类型的秘密，仍需人工复核白名单。'}
    (output / 'release-manifest.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'status': 'passed', 'files_scanned': len(FILES), 'archives': [{'file': x['file'], 'size_bytes': x['size_bytes']} for x in outputs]}, ensure_ascii=False))

if __name__ == '__main__':
    main()
