// Only for CJ_MODE=fast. With -fsanitize-coverage, clang calls these three names for copies of whole structs.
// Normally AddressSanitizer brings them. Without the checks we must bring them ourselves.
void *__asan_memcpy(void *to, const void *from, unsigned long n) { return __builtin_memcpy(to, from, n); }
void *__asan_memmove(void *to, const void *from, unsigned long n) { return __builtin_memmove(to, from, n); }
void *__asan_memset(void *to, int c, unsigned long n) { return __builtin_memset(to, c, n); }
