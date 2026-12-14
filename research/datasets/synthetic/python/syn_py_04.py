# Synthetic sample syn_py_04 (family: syn_fam_py_04, provenance: synthetic-tv4-w23)
import sys


def main() -> None:
    parts = sys.stdin.read().split()
    if not parts:
        return
    n = int(parts[0])
    total = 0
    for candidate in range(2, n):
        prime = True
        step = 2
        while step * step <= candidate:
            if candidate % step == 0:
                prime = False
                break
            step += 1
        if prime:
            total += 1
    print(total)


if __name__ == "__main__":
    main()
