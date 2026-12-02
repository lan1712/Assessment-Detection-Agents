#include <iostream>
#include <vector>

using namespace std;

class Solution {
public:
    int countPrimes(int n) {
        if (n < 3) return 0;

        vector<bool> isPrime(n, true);
        isPrime[0] = isPrime[1] = false;

        for (long long i = 2; i * i < n; ++i) {
            if (isPrime[i]) {
                for (long long j = i * i; j < n; j += i) {
                    isPrime[j] = false;
                }
            }
        }

        int count = 0;
        for (int i = 2; i < n; ++i) {
            if (isPrime[i]) ++count;
        }
        return count;
    }
};

// Thêm hàm main để chạy thử trên máy
int main() {
    Solution sol;
    int n ;
    cin >> n;
    cout << sol.countPrimes(n) << endl;
    return 0;
}