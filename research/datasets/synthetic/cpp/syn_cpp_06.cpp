#include <iostream>
#include <vector>

int binary_search_first(const std::vector<int>& arr, int target) {
    int lo = 0;
    int hi = static_cast<int>(arr.size()) - 1;
    int ans = -1;
    while (lo <= hi) {
        int mid = lo + (hi - lo) / 2;
        if (arr[mid] == target) {
            ans = mid;
            hi = mid - 1;
        } else if (arr[mid] < target) {
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    return ans;
}

int main() {
    std::vector<int> data = {1, 2, 2, 2, 5, 8, 10};
    std::cout << binary_search_first(data, 2) << "\n";
    return 0;
}
