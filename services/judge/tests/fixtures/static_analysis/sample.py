# Adds two integer values.
def add(a, b):
    return a + b


def main():
    total = 0
    for i in range(3):
        while total < 3:
            total += 1
    return add(total, 1)


if __name__ == "__main__":
    main()
