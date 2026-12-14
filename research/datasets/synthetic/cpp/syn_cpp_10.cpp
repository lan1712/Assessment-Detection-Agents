#include <iostream>
#include <vector>

int grid_min_path_sum(const std::vector<std::vector<int>>& grid) {
    if (grid.empty() || grid[0].empty()) {
        return 0;
    }
    size_t rows = grid.size();
    size_t cols = grid[0].size();
    std::vector<int> dp(cols, 0);
    dp[0] = grid[0][0];
    for (size_t c = 1; c < cols; ++c) {
        dp[c] = dp[c - 1] + grid[0][c];
    }
    for (size_t r = 1; r < rows; ++r) {
        dp[0] += grid[r][0];
        for (size_t c = 1; c < cols; ++c) {
            int top = dp[c];
            int left = dp[c - 1];
            dp[c] = (top < left ? top : left) + grid[r][c];
        }
    }
    return dp[cols - 1];
}

int main() {
    std::vector<std::vector<int>> g = {{1, 3, 1}, {1, 5, 1}, {4, 2, 1}};
    std::cout << grid_min_path_sum(g) << "\n";
    return 0;
}
