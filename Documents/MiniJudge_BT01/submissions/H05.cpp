
#include <iostream>
#include <string>
#include <vector>

using namespace std;

class NguyenBan {
    public:
    int countPrimes(int n) {
        int cnt = 0;
        vector<bool> prime(n + 1, true);
        prime[0] = prime[1] = false;
        for (int i = 2; i < n; i++) {
            if (prime[i]) {
                cnt++;
                for (int j = i * 2; j < n; j = j + i) {
                    prime[j] = 0;
                }
            }
        }
        return cnt;
    }
};




int main() {
    NguyenBan nb;
    int n;
    cout << "Enter a number: ";
    if (!(cin >> n) || n < 0) {
        cout << "Please enter a non-negative integer." << endl;
        return 1;
    }
    cout << nb.countPrimes(n) << '\n';
    return 0;
}
