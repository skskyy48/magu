"""저장소 루트의 격리 사본에서 python3 .agents/scripts/backend-review.py <base>."""
import os
from collections import Counter
from pathlib import Path
from subprocess import check_call, check_output, run
import sys
import tempfile
import xml.etree.ElementTree as ET


def diagnostics(report, root):
    doc = ET.parse(report).getroot()
    if doc.tag.split('}')[-1] not in ('pmd', 'pmd-cpd') or doc.findall('{*}error') or doc.findall('{*}configerror'):
        raise ValueError(f'분석 오류: {report}')
    if doc.tag.endswith('pmd-cpd'):
        if not doc.findall('{*}file'):
            raise ValueError('CPD 검사 파일 없음')
        for group in doc.findall('{*}duplication'):
            paths = sorted(str(Path(f.attrib['path']).relative_to(root)) for f in group.findall('{*}file'))
            yield (tuple(paths), group.findtext('{*}codefragment')), group[0].attrib['line']
    else:
        for file in doc.findall('{*}file'):
            name = file.attrib['name']
            lines = (root / name).read_text().splitlines()
            for item in file.findall('{*}violation'):
                line = item.attrib['beginline']
                message = item.text.strip().removesuffix(' the first occurrence is on line ' + line)
                yield (name, item.attrib['rule'], message, lines[int(line) - 1].strip()), line


def compare(out, task):
    old = Counter(key for key, _ in diagnostics(out / f'base-{task}.xml', out / 'base/backend'))
    before = sum(old.values())
    after = added = 0
    for key, line in diagnostics(out / f'head-{task}.xml', Path('backend').resolve()):
        after += 1
        if old[key]:
            old[key] -= 1
        else:
            added += 1
            print('추가', key[0], line, key[1] if task != 'duplicates' else 'CPD')
    print(task, 'fail' if added else 'pass', f'기존 {before}, 현재 {after}, 추가 {added}')
    return added


def main(base):
    os.umask(0o077)
    build = Path('backend/build')
    build.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(dir=build, prefix='review-')).resolve()
    print(out, flush=True)
    rev = check_output(['git', 'rev-parse', '--verify', '--end-of-options', base + '^{commit}'], text=True).strip()
    (out / 'base').mkdir()
    check_call(['git', 'archive', '-o', out / 'src.tar', rev, 'backend/src'])
    check_call(['tar', 'xf', out / 'src.tar', '-C', out / 'base'])
    for root in (out / 'base/backend/src', Path('backend/src')):
        if not any(root.rglob('*.java')) or any(p.is_symlink() for p in root.rglob('*')):
            raise ValueError(f'검사 대상 확인 필요: {root}')
    tasks = ['javaStatic', 'complexity', 'duplicates']
    checks = [side + task[0].upper() + task[1:] for task in tasks for side in ['base', 'head']]
    check_call(['./gradlew', '-q', '-I', Path(__file__).with_suffix('.gradle').resolve(),
                '-PreviewOutput=' + str(out), *checks, 'reviewClasspath'], cwd='backend')
    failed = sum(compare(out, task) for task in tasks)
    for name, command in [
        ('secrets', ['gitleaks', 'dir', '--redact=100', '--no-banner', 'backend/src']),
        ('dependencies', ['osv-scanner', 'scan', 'source', '--offline', '-L', out / 'gradle.lockfile'])
    ]:
        with (out / (name + '.log')).open('w') as log:
            code = run(command, stdout=log, stderr=log).returncode
        print(name, {0: 'pass', 1: 'fail'}.get(code, 'error'), code)
        failed += int(code != 0)
    return int(bool(failed))


if __name__ == '__main__':
    sys.exit(main(sys.argv[1]))
