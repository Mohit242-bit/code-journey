// The last word is forgotten | OUT 3
#include <iostream>
#include <string>
#include <vector>
std::vector<std::string> split(const std::string &line) {
    std::vector<std::string> out;
    std::string word;
    for (char c : line) {
        if (c == ' ') {
            out.push_back(word);
            word.clear();
        } else {
            word += c;
        }
    }
    return out; /*CAUSE*/
}
int main() {
    std::cout << split("one two three").size() << "\n";
}
