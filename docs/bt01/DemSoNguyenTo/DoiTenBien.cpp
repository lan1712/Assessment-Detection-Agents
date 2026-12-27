#include <iostream>
using namespace std;

int main()
{
    int n, dem = 0;

    cin >> n;

    for (int i = 2; i < n; i++)
    {
        int demUoc = 0;

        for (int j = 2; j < i; j++)
        {
            if (i % j == 0)
            {
                demUoc++;
            }
        }

        if (demUoc == 0)
        {
            dem++;
        }
    }

    cout << dem << endl;
}