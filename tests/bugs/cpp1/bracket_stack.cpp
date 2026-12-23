// Too many closing brackets
#include <iostream>
#include <stack>
#include <string>
bool fits(const std::string &text) {
    std::stack<char> open;
    for (char c : text) {
        if (c == '(' || c == '[') open.push(c);
        if (c == ')' || c == ']') {
            char want = c == ')' ? '(' : '[';
            if (open.top() != want) return false;
            open.pop(); /*CAUSE*/
        }
    }
    return open.empty();
}
int main() {
    std::cout << fits("(a[b])") << fits("(a)]") << "\n";
}
