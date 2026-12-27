#include <iostream>
using namespace std;

bool laSoNguyenTo(int so) {
    if (so < 2) return false;
    for (int uoc = 2; uoc * uoc <= so; ++uoc) {
        if (so % uoc == 0) return false;
    }
    return true;
}

int demSoNguyenTo(int n) {
    int bienDem = 0;
    for (int so = 2; so < n; ++so) {
        if (laSoNguyenTo(so)) {
            ++bienDem;
        }
    }
    return bienDem;
}

int main() {
    int n;
    cin >> n;
    cout << demSoNguyenTo(n) << '\n';
    return 0;
}