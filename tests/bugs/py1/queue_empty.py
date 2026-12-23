# pop from an empty list
def run(tasks):
    done = []
    while len(done) < 4:  # CAUSE
        task = tasks.pop(0)
        done.append(task.upper())
    return done


print(run(["wash", "cook", "sleep"]))
