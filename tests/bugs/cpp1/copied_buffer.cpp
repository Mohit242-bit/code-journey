// The class copies only the pointer: both objects give the same memory back
#include <cstring>
#include <iostream>
class Buffer {
    char *data;
public:
    explicit Buffer(const char *text) : data(new char[strlen(text) + 1]) { strcpy(data, text); }
    ~Buffer() { delete[] data; }
    const char *text() const { return data; }
};
int main() {
    Buffer first("hello");
    {
        Buffer second = first; /*CAUSE*/
        std::cout << second.text() << "\n";
    }
    std::cout << first.text() << "\n";
}
