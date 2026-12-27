#include <iostream>
using namespace std;

int main(){

    int n;
    int tempt = 0;
    cout << "Nhap so nguyen to: ";
    cin >> n;

    if (n < 2) {
        cout << "Khong co so nguyen to nho hon 2" << endl;
        return 0;
    }

    for (int i = 2; i < n; i++) {

        bool check = true;

        for (int j = 2; j < i; j++) {
            if (i % j == 0) {
                check = false;
                break;
            }
        }

        if (check == true) {
            tempt++;
        }
    }

    cout << tempt << endl;
}