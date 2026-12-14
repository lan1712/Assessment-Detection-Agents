// Synthetic sample syn_cpp_02 (family: syn_fam_cpp_02, provenance: synthetic-tv4-w23)
#include <iostream>

bool check_prime(int x) {
    if (x < 2) return false;
    for (int d = 2; d * d <= x; ++d) {
        if (x % d == 0) return false;
    }
    return true;
}

int main() {
    int n;
    if (!(std::cin >> n)) return 0;
    int total = 0;
    for (int cur = 2; cur < n; ++cur) {
        if (check_prime(cur)) ++total;
    }
    std::cout << total << "\n";
    return 0;
}
