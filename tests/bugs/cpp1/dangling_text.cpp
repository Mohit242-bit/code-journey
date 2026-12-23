// c_str() of a text that lives only until the end of the line
#include <cstdio>
#include <string>
std::string greet(const std::string &name) { return "Hello and welcome, dear " + name; }
int main() {
    const char *text = greet("Ann").c_str(); /*CAUSE*/
    printf("%s\n", text);
}
