// Synthetic sample syn_cpp_03 (family: syn_fam_cpp_03, provenance: synthetic-tv4-w23)
#include <iostream>

int main() {
    int n;
    if (!(std::cin >> n)) return 0;
    int count = 0;
    for (int x = 2; x < n; ++x) {
        int divisors = 0;
        for (int d = 1; d <= x; ++d) {
            if (x % d == 0) ++divisors;
        }
        if (divisors == 2) ++count;
    }
    std::cout << count << "\n";
    return 0;
}
