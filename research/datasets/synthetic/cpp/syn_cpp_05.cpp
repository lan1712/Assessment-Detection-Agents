// Synthetic sample syn_cpp_05 (family: syn_fam_cpp_05, provenance: synthetic-tv4-w23)
#include <iostream>

int count_primes_edge_case(int n) {
    if (n <= 2) return 0;
    int c = 0;
    for (int k = 2; k < n; ++k) {
        bool ok = true;
        for (int i = 2; i < k; ++i) {
            if (k % i == 0) {
                ok = false;
                break;
            }
        }
        if (ok) ++c;
    }
    return c;
}

int main() {
    int n = 0;
    if (std::cin >> n) {
        std::cout << count_primes_edge_case(n) << "\n";
    }
    return 0;
}
