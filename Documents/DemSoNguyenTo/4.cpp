#include <iostream>
#include <vector>
#include <cmath>

using namespace std;

class Solution {
public:
    int countPrimes(int n) {
        if (n <= 2) {
            return 0;
        }

        vector<bool> prime(n, true);
        prime[0] = false;
        prime[1] = false;

        for (int i = 2; i <= sqrt(n - 1); i++) {
            if (prime[i]) {
                for (int j = i * i; j < n; j += i) {
                    prime[j] = false;
                }
            }
        }

        int result = 0;

        for (int k = 2; k < n; k++) {
            result += prime[k];
        }

        return result;
    }
};

int main() {
    Solution sol;
    int n;
    cin >> n;
    cout << sol.countPrimes(n) << endl;
    return 0;
}