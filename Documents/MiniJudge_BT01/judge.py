#!/usr/bin/env python3
"""Week 1 local CLI prototype. Run only on a dedicated Linux VM."""
import argparse
import csv
import hashlib
import json
import os
import shutil
import stat
import subprocess
import tempfile
from contextlib import contextmanager
from pathlib import Path
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parent
RUN_LIMITS = dict(cpu_seconds=2, wall_seconds=5, memory_kb=131072, processes=1, file_kb=1024)
COMPILE_LIMITS = dict(cpu_seconds=20, wall_seconds=40, memory_kb=524288, processes=32, file_kb=16384)


def parse_meta(text):
    return dict(line.split(':', 1) for line in text.splitlines() if ':' in line)


def verdict(rc, meta, actual, expected, compile=False):
    if rc not in (0, 1) or not meta or meta.get('status') == 'XX':
        return 'IE'
    if 'cg-oom-killed' in meta:
        return 'CE' if compile else 'MLE'
    if meta.get('status') == 'TO':
        return 'CE' if compile else 'TLE'
    if rc == 1 or meta.get('status') in ('RE', 'SG'):
        return 'CE' if compile else 'RE'
    if meta.get('exitcode') != '0' or meta.get('status'):
        return 'IE'
    return 'AC' if compile or actual.strip() == expected.strip() else 'WA'


def score(statuses):
    return None if 'IE' in statuses else statuses.count('AC')


def command(args, **kwargs):
    return subprocess.run(args, check=False, **kwargs)


@contextmanager
def sandbox(box_id):
    base = ['isolate', '--cg', f'--box-id={box_id}']
    result = command(base + ['--init'], capture_output=True, text=True, timeout=20)
    if result.returncode:
        raise RuntimeError('init failed: ' + result.stderr)
    try:
        box = Path(result.stdout.strip()) / 'box'
        if not box.is_absolute() or not box.is_dir():
            raise RuntimeError('Invalid sandbox directory')
        yield base, box
    finally:
        result = command(base + ['--cleanup'], capture_output=True, text=True, timeout=20)
        if result.returncode:
            raise RuntimeError('cleanup failed: ' + result.stderr)


def execute(base, args, limits, stdin, logdir, compile=False):
    logdir.mkdir(parents=True, exist_ok=False)
    meta_path = logdir / 'result.meta'
    flags = [f'--time={limits["cpu_seconds"]}', f'--wall-time={limits["wall_seconds"]}',
             f'--cg-mem={limits["memory_kb"]}', f'--processes={limits["processes"]}',
             f'--fsize={limits["file_kb"]}', '--open-files=128', '--core=0',
             f'--meta={meta_path}', '--env=PATH=/usr/bin:/bin', '--env=LANG=C']
    # Inherit host-owned output files, not paths writable by the sandbox program.
    with (logdir/'stdout.txt').open('wb') as out, (logdir/'stderr.txt').open('wb') as err:
        result = command(base + flags + ['--run', '--'] + args,
                         input=stdin.encode(), stdout=out, stderr=err,
                         timeout=limits['wall_seconds'] + 20)
    meta = parse_meta(meta_path.read_text(errors='replace')) if meta_path.exists() else {}
    actual = read_log(logdir/'stdout.txt')
    return result.returncode, meta, actual


def read_log(path):
    with path.open('rb') as f:
        return f.read(16*1024*1024).decode('utf-8', errors='replace')


def copy_binary(src, dst):
    # Do not follow links or block on a FIFO created by submitted code.
    fd = os.open(src, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as f:
        info = os.fstat(f.fileno())
        if not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= 16*1024*1024:
            raise RuntimeError('Invalid compiler artifact')
        with dst.open('wb') as out:
            shutil.copyfileobj(f, out)
    dst.chmod(0o755)


def judge_submission(source, cases, box_id, run_dir):
    sid = source.stem
    folder = run_dir / sid
    folder.mkdir()
    with tempfile.TemporaryDirectory(prefix='minijudge-') as temp:
        binary = Path(temp) / 'program'
        with sandbox(box_id) as (base, box):
            shutil.copyfile(source, box/'main.cpp')
            rc, meta, out = execute(base, ['/usr/bin/g++','-std=c++17','-O2','/box/main.cpp','-o','/box/program'],
                                    COMPILE_LIMITS, '', folder/'compile', compile=True)
            compilation = verdict(rc, meta, out, '', compile=True)
            if compilation == 'AC':
                copy_binary(box/'program', binary)
        rows = []
        for case in cases:
            tid = case['test_case_id']
            actual, meta, rc = '', {}, None
            status = compilation
            if compilation == 'AC':
                with sandbox(box_id) as (base, box):
                    shutil.copyfile(binary, box/'program')
                    (box/'program').chmod(0o755)
                    rc, meta, actual = execute(base, ['/box/program'], RUN_LIMITS, case['input'], folder/tid)
                    status = verdict(rc, meta, actual, case['expected_output'])
            rows.append(dict(submission_id=sid, test_case_id=tid, input=case['input'].strip(),
                             expected_output=case['expected_output'].strip(), actual_output=actual,
                             status=status, executed=rc is not None, cpu_seconds=meta.get('time'),
                             wall_seconds=meta.get('time-wall'), cg_memory_kb=meta.get('cg-mem'),
                             max_rss_kb=meta.get('max-rss'), exitcode=meta.get('exitcode'),
                             isolate_returncode=rc, metadata=meta))
            print(f'{sid:8} {tid:5} {case["input"].strip():>8} {status:4} CPU={meta.get("time", "-")}s RAM={meta.get("cg-mem", "-")}KB', flush=True)
        total = score([r['status'] for r in rows])
        return dict(submission_id=sid, source_sha256=hashlib.sha256(source.read_bytes()).hexdigest(),
                    compilation_status=compilation, correctness_score=total,
                    max_correctness=len(cases), tests=rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--submission', help='Example: H03 (without .cpp)')
    parser.add_argument('--box-id', type=int, default=0, help='Dedicated unused Isolate box ID')
    args = parser.parse_args()
    if os.geteuid() == 0:
        parser.error('Run as normal user in isolate group, not root')
    if not shutil.which('isolate') or not shutil.which('g++'):
        parser.error('Missing isolate or g++')
    data = json.loads((ROOT/'test_cases.json').read_text())
    cases = data['test_cases']
    sources = sorted((ROOT/'submissions').glob('*.cpp'))
    if args.submission:
        sources = [s for s in sources if s.stem == args.submission]
    if not sources:
        parser.error('No matching C++ files')
    if len(cases) != 5 or any(c['weight'] != 1 for c in cases):
        parser.error('Week 1 expects five tests of one point each')
    run_dir = ROOT/'results'/datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S_%fZ')
    run_dir.mkdir(parents=True)
    report = dict(problem_id=data['problem_id'], test_version=data['version'], engine='isolate',
                  isolate_version=command(['isolate','--version'], capture_output=True,text=True).stdout.strip(),
                  compiler=command(['g++','--version'],capture_output=True,text=True).stdout.splitlines()[0],
                  run_limits=RUN_LIMITS, compile_limits=COMPILE_LIMITS, submissions=[])
    print('BT01 — COUNT PRIMES | MiniJudge', flush=True)
    try:
        for source in sources:
            item = judge_submission(source,cases,args.box_id,run_dir)
            report['submissions'].append(item)
            print(f'{source.stem} Correctness: {item["correctness_score"]}/5\n',flush=True)
            if item['correctness_score'] is None:
                raise RuntimeError('Sandbox internal error; inspect logs, do not grade this run')
    except (OSError, RuntimeError, subprocess.SubprocessError) as exc:
        report['error'] = str(exc)
        print('SYSTEM ERROR:', exc)
    report['complete'] = 'error' not in report and len(report['submissions']) == len(sources)
    (run_dir/'results.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    fields = ['submission_id','test_case_id','input','expected_output','actual_output','status','executed','cpu_seconds','wall_seconds','cg_memory_kb','max_rss_kb','exitcode','isolate_returncode']
    with (run_dir/'results.csv').open('w',encoding='utf-8-sig',newline='') as f:
        writer=csv.DictWriter(f,fieldnames=fields,extrasaction='ignore'); writer.writeheader()
        for item in report['submissions']:
            for row in item['tests']:
                row = row.copy()
                # Prevent spreadsheet formula interpretation of untrusted program output.
                if row['actual_output'].lstrip().startswith(('=','+','-','@')):
                    row['actual_output'] = "'" + row['actual_output']
                writer.writerow(row)
    with (run_dir/'summary.csv').open('w',encoding='utf-8-sig',newline='') as f:
        writer=csv.writer(f); writer.writerow(['submission_id','TC01','TC02','TC03','TC04','TC05','correctness_score'])
        for item in report['submissions']:
            writer.writerow([item['submission_id'],*[r['status'] for r in item['tests']],item['correctness_score']])
    print('Results:',run_dir)
    return 0 if report['complete'] else 2

if __name__ == '__main__':
    raise SystemExit(main())
