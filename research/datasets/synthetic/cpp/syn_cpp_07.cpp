#include <algorithm>
#include <iostream>
#include <vector>

long long max_subarray_sum(const std::vector<int>& nums) {
    if (nums.empty()) {
        return 0;
    }
    long long current = nums[0];
    long long best = nums[0];
    for (size_t i = 1; i < nums.size(); ++i) {
        current = std::max<long long>(nums[i], current + nums[i]);
        best = std::max(best, current);
    }
    return best;
}

int main() {
    std::vector<int> nums = {-2, 1, -3, 4, -1, 2, 1, -5, 4};
    std::cout << max_subarray_sum(nums) << "\n";
    return 0;
}
