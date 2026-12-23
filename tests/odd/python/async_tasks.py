import asyncio


async def work(name, n):
    total = 0
    for i in range(n):
        await asyncio.sleep(0.001 * (3 - n))
        total += i
    return name, total


async def numbers(n):
    for i in range(n):
        await asyncio.sleep(0)
        yield i


class Lock:
    async def __aenter__(self):
        await asyncio.sleep(0)
        return "key"

    async def __aexit__(self, *a):
        await asyncio.sleep(0)


async def main():
    print(await work("one", 2))
    print(await asyncio.gather(work("a", 1), work("b", 2), work("c", 3)))
    print([i async for i in numbers(4) if i])
    async for i in numbers(2):
        print("got", i)
    async with Lock() as k:
        print(k)
    t = asyncio.create_task(work("late", 2))
    await asyncio.sleep(0)
    t.cancel()
    try:
        await t
    except asyncio.CancelledError:
        print("cancelled")


asyncio.run(main())
print("end")
