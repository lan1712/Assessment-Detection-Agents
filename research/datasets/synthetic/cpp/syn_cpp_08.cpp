#include <cctype>
#include <iostream>
#include <string>

bool is_palindrome_alnum(const std::string& s) {
    size_t left = 0;
    size_t right = s.size();
    while (left < right) {
        while (left < right && !std::isalnum(static_cast<unsigned char>(s[left]))) {
            ++left;
        }
        while (left < right && !std::isalnum(static_cast<unsigned char>(s[right - 1]))) {
            --right;
        }
        if (left < right) {
            char a = static_cast<char>(std::tolower(static_cast<unsigned char>(s[left])));
            char b = static_cast<char>(std::tolower(static_cast<unsigned char>(s[right - 1])));
            if (a != b) {
                return false;
            }
            ++left;
            --right;
        }
    }
    return true;
}

int main() {
    std::cout << (is_palindrome_alnum("A man, a plan, a canal: Panama") ? 1 : 0) << "\n";
    return 0;
}
