#include <iostream>
#include <vector>

int count_prefix_ge(const std::vector<int>& values, int threshold) {
    int count = 0;
    for (int v : values) {
        if (v >= threshold) {
            ++count;
        }
    }
    return count;
}

int main() {
    std::vector<int> vals = {10, 20, 30, 40, 50};
    std::cout << count_prefix_ge(vals, 30) << "\n";
    return 0;
}
