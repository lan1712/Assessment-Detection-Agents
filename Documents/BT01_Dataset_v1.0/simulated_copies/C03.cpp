#include <iostream>
#include <cmath>
using namespace std;

int main()
{
    int n, dem = 0;

    cin >> n;

    for (int i = 2; i < n; i++)
    {
        int laNguyenTo = 1;

        for (int j = 2; j <= sqrt(i); j++)
        {
            if (i % j == 0)
            {
                laNguyenTo = 0;
                break;
            }
        }

        if (laNguyenTo == 1)
            dem++;
    }

    cout << dem  ;

    return 0;
}