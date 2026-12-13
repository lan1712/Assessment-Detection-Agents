#!/bin/bash
set -euo pipefail

export PATH=/usr/sbin:/usr/bin:/sbin:/bin
export LANG=C
export LC_ALL=C

TARGET=/var/local/lib/isolate
IMAGE=/var/local/lib/judge-storage/isolate-quota.img
UUID=2eea4efd-c000-4fe6-8f05-108d2dccfad7

test "$(findmnt -n -o SOURCE --mountpoint "$TARGET")" = /dev/loop0
test "$(findmnt -n -o UUID --mountpoint "$TARGET")" = "$UUID"
test "$(cat /sys/block/loop0/loop/backing_file)" = "$IMAGE"

verify_quota() {
    local evidence

    evidence=$(/usr/local/libexec/judge-quota-state-probe) || return 1

    printf '%s\n' "$evidence" |
        /opt/judge-native-venv/bin/python -I -B -c '
import sys
sys.path.insert(0, "/opt/judge-native-mvp")
from sandbox.quota_evidence import parse_quota_evidence
evidence = parse_quota_evidence(sys.stdin.buffer.read(16385))
assert evidence.is_empty()
print("PASS: Kernel quota accounting and enforcement")
'
}

if verify_quota; then
    exit 0
fi

/usr/sbin/quotaon -u "$TARGET"

verify_quota
