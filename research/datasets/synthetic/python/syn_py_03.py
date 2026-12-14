# Synthetic sample syn_py_03 (family: syn_fam_py_03, provenance: synthetic-tv4-w23)
import sys


def main() -> None:
    tokens = sys.stdin.read().split()
    if not tokens:
        return
    n = int(tokens[0])
    count = 0
    for num in range(2, n):
        div_count = 0
        for div in range(1, num + 1):
            if num % div == 0:
                div_count += 1
        if div_count == 2:
            count += 1
    print(count)


if __name__ == "__main__":
    main()
