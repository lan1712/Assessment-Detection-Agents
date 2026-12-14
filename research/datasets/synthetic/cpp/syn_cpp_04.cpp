// Synthetic sample syn_cpp_04 (family: syn_fam_cpp_04, provenance: synthetic-tv4-w23)
#include <iostream>

int main() {
    int n;
    if (!(std::cin >> n)) return 0;
    int ans = 0;
    for (int val = 2; val < n; ++val) {
        bool prime_flag = true;
        for (int factor = 2; factor * factor <= val; ++factor) {
            if (val % factor == 0) {
                prime_flag = false;
                break;
            }
        }
        if (prime_flag) ans += 1;
    }
    std::cout << ans << "\n";
    return 0;
}
