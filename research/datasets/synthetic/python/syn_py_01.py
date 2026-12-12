# Synthetic sample syn_py_01 (family: syn_fam_py_01, provenance: synthetic-tv4-w23)
import sys


def count_primes_sieve(n: int) -> int:
    if n <= 2:
        return 0
    sieve = [True] * n
    sieve[0] = sieve[1] = False
    p = 2
    while p * p < n:
        if sieve[p]:
            for multiple in range(p * p, n, p):
                sieve[multiple] = False
        p += 1
    return sum(1 for flag in sieve if flag)


def main() -> None:
    raw = sys.stdin.read().strip()
    if not raw:
        return
    n = int(raw.split()[0])
    print(count_primes_sieve(n))


if __name__ == "__main__":
    main()
