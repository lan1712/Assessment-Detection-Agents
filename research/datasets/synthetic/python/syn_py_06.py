def binary_search_first(arr: list[int], target: int) -> int:
    lo, hi = 0, len(arr) - 1
    ans = -1
    while lo <= hi:
        mid = lo + (hi - lo) // 2
        if arr[mid] == target:
            ans = mid
            hi = mid - 1
        elif arr[mid] < target:
            lo = mid + 1
        else:
            hi = mid - 1
    return ans


if __name__ == "__main__":
    print(binary_search_first([1, 2, 2, 2, 5, 8, 10], 2))
