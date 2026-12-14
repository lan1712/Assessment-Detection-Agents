// Synthetic sample syn_cpp_01 (family: syn_fam_cpp_01, provenance: synthetic-tv4-w23)
#include <iostream>
#include <vector>

int count_primes_below(int n) {
    if (n <= 2) return 0;
    std::vector<bool> is_prime(n, true);
    is_prime[0] = is_prime[1] = false;
    for (int i = 2; i * i < n; ++i) {
        if (is_prime[i]) {
            for (int j = i * i; j < n; j += i) {
                is_prime[j] = false;
            }
        }
    }
    int cnt = 0;
    for (int i = 2; i < n; ++i) {
        if (is_prime[i]) ++cnt;
    }
    return cnt;
}

int main() {
    int n;
    if (!(std::cin >> n)) return 0;
    std::cout << count_primes_below(n) << "\n";
    return 0;
}
