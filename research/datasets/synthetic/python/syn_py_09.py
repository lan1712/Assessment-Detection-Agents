def count_prefix_ge(values: list[int], threshold: int) -> int:
    return sum(1 for v in values if v >= threshold)


if __name__ == "__main__":
    print(count_prefix_ge([10, 20, 30, 40, 50], 30))
