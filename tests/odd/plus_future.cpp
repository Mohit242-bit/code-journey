#include <chrono>
#include <future>
#include <iostream>
#include <numeric>
#include <shared_mutex>
#include <thread>
#include <vector>
long part(const std::vector<int> &v, size_t from, size_t to) { return std::accumulate(v.begin() + from, v.begin() + to, 0L); }
int main() {
  std::vector<int> v(400, 3);
  auto a = std::async(std::launch::async, part, std::cref(v), 0, 200), b = std::async(std::launch::async, part, std::cref(v), 200, 400);
  std::promise<int> p;
  auto f = p.get_future();
  std::thread t([&p] { std::this_thread::sleep_for(std::chrono::milliseconds(20)); p.set_value(5); });
  std::cout << a.get() + b.get() + f.get() << "\n";
  t.join();
  auto bad = std::async(std::launch::async, []() -> int { throw 3; });
  try { bad.get(); } catch (int n) { std::cout << "threw " << n << "\n"; }
  std::once_flag once;
  for (int i = 0; i < 3; i++) std::call_once(once, [] { std::cout << "once\n"; });
}
