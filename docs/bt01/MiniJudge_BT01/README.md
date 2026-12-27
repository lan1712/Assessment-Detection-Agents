# MiniJudge — BT01 Count Primes (Week 1)

CLI prototype for Ubuntu 26.04 / Isolate 2.7, Python standard library only.
Run in dedicated VM as normal user in isolate group. No Docker, no Judge0.
Do not expose as public service or run concurrently with other Isolate jobs using the same box ID. `--init` resets the selected box. No disk quota configured; use only the reviewed group samples in this prototype. Production requires disk quota, concurrency management, stronger operational controls and security testing.

## Run

```bash
cd ~/HKDN/MiniJudge
isolate --version
python3 --version
g++ --version
python3 -m unittest discover -s tests -v
python3 judge.py --submission H03
python3 judge.py
```

Use `--box-id 1` only if that ID is available; default 0. Each compilation and each test gets a fresh sandbox. Compilation uses 20s CPU / 40s wall / 512 MiB / 32 processes; runtime uses 2s CPU / 5s wall / 128 MiB / 1 process. These limits are provisional. Network is not shared. Output comparison strips leading/trailing whitespace only. Extra prompts are WA. MLE requires cgroup OOM evidence; allocation failures without that evidence may be RE. Compilation failures (including compile resource limits) are CE; infrastructure errors are IE, never scored as student errors. Each AC earns 1 point. A compilation failure marks all tests CE without executing them.

## Sources (original bytes preserved)

H01 = 1(1).cpp; H02 = 2(1).cpp; H03 = 3(2).cpp; H04 = 4(1).cpp; H05 = 5(2).cpp. No copied samples included. test_cases.json unchanged from group file; actual provisional limits recorded in results.json.

## Outputs

Each invocation creates a timestamped directory in results/ (no overwrite).
- results.json: execution metadata, source SHA256, settings and per-submission scores.
- results.csv: one row per test, for review. Spreadsheet formula-like output is escaped.
- summary.csv: one row per submission, for Ground Truth Sandbox sheet.
- Hxx/compile and Hxx/TCxx: stdout.txt, stderr.txt, result.meta.
Only use complete reports for final assessment. IE or incomplete execution needs investigation.

## Verification status

Unit tests validate parsing, verdict and score. Isolate is not installed in the creation environment, so actual isolated compile/run still needs verification on user's VM. No fabricated results are included.
