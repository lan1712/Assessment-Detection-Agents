#include <iostream>

// Adds two integer values.
int add(int a, int b) {
    return a + b;
}

int main() {
    int total = 0;
    for (int i = 0; i < 3; ++i) {
        while (total < 3) {
            ++total;
        }
    }
    do {
        --total;
    } while (total > 0);
    return add(total, 1);
}
