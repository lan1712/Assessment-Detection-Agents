#include <iostream>
using namespace std;

bool kiemTra(int x)
{
    if (x < 2)
        return false;

    for (int i = 2; i < x; i++)
    {
        if (x % i == 0)
            return false;
    }

    return true;
}

int main()
{
    int n, soLuong = 0;

    cin >> n;

    for (int i = 2; i < n; i++)
    {
        if (kiemTra(i))
            soLuong++;
    }

    cout << soLuong;

    return 0;
}