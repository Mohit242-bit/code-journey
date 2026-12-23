// cj-cc puts this in front of every C++ file. Normally the text functions (std::string) are taken ready-made out of the C++
// library, and then the recorder cannot see them. With this setting the compiler builds them again, together with your program.
// No function and no type that a program could use is added, so a missing #include stays an error.
#if defined(__cplusplus) && defined(__has_include)
#if __has_include(<bits/c++config.h>)
#include <bits/c++config.h>
#undef _GLIBCXX_EXTERN_TEMPLATE
#define _GLIBCXX_EXTERN_TEMPLATE -1
// The library can check itself: "is this list empty?", "does this place exist?". Normally such a check ends the program.
// Ours only writes it into the recording, and the program goes on as it always does.
#ifndef _GLIBCXX_ASSERTIONS
#define _GLIBCXX_ASSERTIONS 1
#undef __glibcxx_assert
extern "C" void cj_broken(const char *) noexcept;
#define __glibcxx_assert(what) do { if (__builtin_expect(!bool(what), false)) cj_broken(#what); } while (false)
#endif
#endif
#endif
