#include <iostream>
#include <string>
#include <vector>
int main() {
  std::string größe = "Grüße 🙂";
  std::vector<std::string> wörter{"ä", "日本", "<b>&\"'"};
  size_t n = 0;
  for (const auto &w : wörter) n += w.size();
  std::cout << größe << größe.size() << " " << n << "\n";
  std::wstring w = L"weit";
  std::u32string u = U"🙂a";
  std::cout << w.size() << u.size() << "\n";
}
