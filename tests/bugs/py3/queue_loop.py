# hang
def drain(jobs):
    done = []
    i = 0
    while i < len(jobs):
        if jobs[i] == "skip":
            continue  # CAUSE
        done.append(jobs[i])
        i += 1
    return done


print(drain(["a", "skip", "b"]))
