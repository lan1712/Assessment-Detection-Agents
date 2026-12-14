# Synthetic sample syn_py_02 (family: syn_fam_py_02, provenance: synthetic-tv4-w23)
import math
import sys


def is_prime_num(x: int) -> bool:
    if x < 2:
        return False
    limit = math.isqrt(x)
    for d in range(2, limit + 1):
        if x % d == 0:
            return False
    return True


def main() -> None:
    data = sys.stdin.read().split()
    if not data:
        return
    n = int(data[0])
    print(sum(1 for x in range(2, n) if is_prime_num(x)))


if __name__ == "__main__":
    main()
