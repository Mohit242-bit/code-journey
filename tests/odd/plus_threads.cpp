#include <atomic>
#include <condition_variable>
#include <iostream>
#include <mutex>
#include <queue>
#include <thread>
#include <vector>
std::mutex m;
std::condition_variable ready;
std::queue<int> work;
bool done = false;
std::atomic<int> sum{0};
void worker() {
  for (;;) {
    std::unique_lock<std::mutex> lock(m);
    ready.wait(lock, [] { return done || !work.empty(); });
    if (work.empty()) return;
    int n = work.front();
    work.pop();
    lock.unlock();
    sum += n * n;
  }
}
int main() {
  std::vector<std::thread> all;
  for (int i = 0; i < 3; i++) all.emplace_back(worker);
  for (int i = 1; i <= 20; i++) {
    std::lock_guard<std::mutex> lock(m);
    work.push(i);
    ready.notify_one();
  }
  { std::lock_guard<std::mutex> lock(m); done = true; }
  ready.notify_all();
  for (auto &t : all) t.join();
  std::cout << sum << "\n";
}
