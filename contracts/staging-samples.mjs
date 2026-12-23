export const statement = 'Read two integers between -1000 and 1000 from stdin and print their sum.'
export const maximumStatement =
  'Read two integers between -1000 and 1000 from stdin and print the larger value.'
export const samples = {
  python: [
    'print(sum(map(int, input().split())))',
    'a, b = map(int, input().split())\nprint(a + b)',
    'x, y = map(int, input().split())\nprint(x + y)',
  ],
  cpp: [
    '#include <iostream>\nint main() { int a, b; std::cin >> a >> b; std::cout << a + b; }',
    '#include <iostream>\nint main() { int x, y; std::cin >> x >> y; std::cout << x + y; }',
    '#include <iostream>\nint main() { long a, b; std::cin >> a >> b; std::cout << a + b; }',
  ],
}
