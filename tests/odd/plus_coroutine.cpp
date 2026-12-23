#include <coroutine>
#include <iostream>
struct Gen {
  struct promise_type {
    int now = 0;
    Gen get_return_object() { return Gen{std::coroutine_handle<promise_type>::from_promise(*this)}; }
    std::suspend_always initial_suspend() { return {}; }
    std::suspend_always final_suspend() noexcept { return {}; }
    std::suspend_always yield_value(int x) { now = x; return {}; }
    void return_void() {}
    void unhandled_exception() {}
  };
  std::coroutine_handle<promise_type> h;
  bool next() { h.resume(); return !h.done(); }
  ~Gen() { h.destroy(); }
};
Gen count(int n) { for (int i = 1; i <= n; i++) co_yield i * i; }
int main() {
  Gen g = count(4);
  int sum = 0;
  while (g.next()) sum += g.h.promise().now;
  std::cout << sum << "\n";
}
