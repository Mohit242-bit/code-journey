// The tree walks to the same child again and again
#include <iostream>
#include <vector>
struct Folder {
    int size = 1;
    std::vector<Folder *> inside;
    int total() const {
        int sum = size;
        for (const Folder *f : inside) sum += f->total();
        return sum;
    }
};
int main() {
    Folder home, music;
    home.inside.push_back(&music);
    music.inside.push_back(&home); /*CAUSE*/
    std::cout << home.total() << "\n";
}
