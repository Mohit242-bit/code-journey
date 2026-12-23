import queue
import threading

box = queue.Queue()
lock = threading.Lock()
total = 0


def add(n):
    global total
    for i in range(n):
        with lock:
            total += i


def read():
    while (x := box.get()) is not None:
        out.append(x * 2)


out = []
threads = [threading.Thread(target=add, args=(20,)) for _ in range(4)]
reader = threading.Thread(target=read)
reader.start()
for t in threads:
    t.start()
for i in range(5):
    box.put(i)
box.put(None)
for t in threads + [reader]:
    t.join()
print(total, out)
