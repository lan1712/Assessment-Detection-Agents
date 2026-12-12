# Synthetic sample syn_py_05 (family: syn_fam_py_05, provenance: synthetic-tv4-w23)
import sys


def primes_below(n: int) -> int:
    if n <= 2:
        return 0
    found = 0
    for v in range(2, n):
        flag = True
        for i in range(2, v):
            if v % i == 0:
                flag = False
                break
        if flag:
            found += 1
    return found


def main() -> None:
    items = sys.stdin.read().split()
    if items:
        print(primes_below(int(items[0])))


if __name__ == "__main__":
    main()
