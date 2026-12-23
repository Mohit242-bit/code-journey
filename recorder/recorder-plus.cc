// recorder-plus.cc: what C++ programs need on top of recorder.c. Only linked into programs that are linked by a C++ compiler.
//   1. cout and cerr print through our own stdout and stderr, so that we see it.
//   2. Exceptions: where was one thrown, what did it say, and which function caught it?
//   3. Functions of the C++ library that write into memory (library-plus.def).
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cxxabi.h>
#include <exception>
#include <iostream>
#include <list>
#include <map>
#include <string>
#include <typeinfo>
#if __has_include(<ext/stdio_sync_filebuf.h>)
#include <ext/stdio_sync_filebuf.h>
#define GNU_LIBRARY 1
#endif

extern "C" {
void cj_wrote(const void *to, size_t n, uint64_t pc);
void cj_waits(uint64_t pc);
void cj_touched(void);
void cj_thrown(const char *text, size_t n, uint64_t pc);
void cj_caught(uint64_t frame, uint64_t pc);
void cj_problem(const char *text, size_t n, uint64_t pc);
int cj_records(void);
}
#define PC ((uint64_t)__builtin_return_address(0))

// ---------------------------------------------------------------- functions that write

#define COMMON(ret, name, params, args, before, after) \
    extern "C" ret __real_##name params __attribute__((weak)); \
    extern "C" ret __wrap_##name params { uint64_t pc = PC; before; ret r = __real_##name args; after; return r; }
#define FILL(ret, name, params, args, to, len) COMMON(ret, name, params, args, , cj_wrote(to, len, pc))
#define READS(ret, name, params, args, to, len) COMMON(ret, name, params, args, cj_waits(pc), cj_wrote(to, len, pc))
#define TEXT(name, params, args, to) COMMON(void *, name, params, args, cj_waits(pc), cj_wrote(to, sizeof *to, pc); cj_wrote(to->data(), to->size() + 1, pc))
#define FILE(name, params, args) \
    extern "C" void __real_##name params __attribute__((weak)); \
    extern "C" void __wrap_##name params { cj_touched(); __real_##name args; }
#define SPECIAL(name)
#include "library-plus.def"
#undef FILE

// With C++20 the compiler puts these four functions directly into the code, but the recorder still asks for their addresses.
// Nobody else has them, so without these lines a C++20 program with a std::string cannot be put together.
#define ROOM(letter, type) \
    extern "C" __attribute__((weak)) void *cj_take_##letter(void *, size_t n) __asm__("_ZNSaI" #letter "E8allocateEm"); \
    void *cj_take_##letter(void *, size_t n) { return ::operator new(n * sizeof(type)); } \
    extern "C" __attribute__((weak)) void cj_give_##letter(void *, type *p, size_t) __asm__("_ZNSaI" #letter "E10deallocateEP" #letter "m"); \
    void cj_give_##letter(void *, type *p, size_t) { ::operator delete(p); }
ROOM(c, char)
ROOM(w, wchar_t)

// A check of the library said no (see plus.h). The rules about how to use an atomic or a random number are not interesting here.
extern "C" __attribute__((visibility("default"))) void cj_broken(const char *what) noexcept { if (cj_records()) cj_problem(what, strlen(what), PC); }

// ---------------------------------------------------------------- maps, sets and lists

// The arrows between the things in a map or a list are changed by ready-made functions of the library. We look before and after, and tell what is new.
#ifdef GNU_LIBRARY
namespace {
template <class Node> struct Watch {
    static const int MOST = 700;
    Node *node[MOST], was[MOST];
    int n = 0;
    void add(const Node *x) {
        if (!x || n >= MOST) return;
        for (int i = n; i-- > 0 && i > n - 24;) if (node[i] == x) return;
        node[n] = const_cast<Node *>(x); was[n++] = *x;
    }
    void tell(uint64_t pc) { for (int i = 0; i < n; i++) if (memcmp(&was[i], node[i], sizeof(Node))) cj_wrote(node[i], sizeof(Node), pc); }
};
typedef std::_Rb_tree_node_base Leaf;
typedef std::__detail::_List_node_base Link;
void around(Watch<Leaf> &w, Leaf *x) {                         // everything that a turn at x can touch
    if (!x) return;
    w.add(x);
    for (Leaf *k : {x->_M_left, x->_M_right}) if (k) { w.add(k); w.add(k->_M_left); w.add(k->_M_right); }
}
void upwards(Watch<Leaf> &w, Leaf *x, Leaf *top) { for (int i = 0; x && x != top && i < 80; i++, x = x->_M_parent) around(w, x); w.add(top); }
void near(Watch<Link> &w, const Link *x) { if (x) { w.add(x); w.add(x->_M_next); w.add(x->_M_prev); } }
}
extern "C" {
void __real__ZSt29_Rb_tree_insert_and_rebalancebPSt18_Rb_tree_node_baseS0_RS_(bool, Leaf *, Leaf *, Leaf &) __attribute__((weak));
void __wrap__ZSt29_Rb_tree_insert_and_rebalancebPSt18_Rb_tree_node_baseS0_RS_(bool left, Leaf *x, Leaf *up, Leaf &top) {
    if (!cj_records()) return __real__ZSt29_Rb_tree_insert_and_rebalancebPSt18_Rb_tree_node_baseS0_RS_(left, x, up, top);
    Watch<Leaf> w;
    upwards(w, up, &top);
    __real__ZSt29_Rb_tree_insert_and_rebalancebPSt18_Rb_tree_node_baseS0_RS_(left, x, up, top);
    cj_wrote(x, sizeof *x, PC);
    w.tell(PC);
}
Leaf *__real__ZSt28_Rb_tree_rebalance_for_erasePSt18_Rb_tree_node_baseRS_(Leaf *, Leaf &) __attribute__((weak));
Leaf *__wrap__ZSt28_Rb_tree_rebalance_for_erasePSt18_Rb_tree_node_baseRS_(Leaf *x, Leaf &top) {
    if (!cj_records()) return __real__ZSt28_Rb_tree_rebalance_for_erasePSt18_Rb_tree_node_baseRS_(x, top);
    Watch<Leaf> w;
    Leaf *low = x->_M_right;
    while (low && low->_M_left) low = low->_M_left;
    upwards(w, low ? low : x, &top);
    Leaf *r = __real__ZSt28_Rb_tree_rebalance_for_erasePSt18_Rb_tree_node_baseRS_(x, top);
    w.tell(PC);
    return r;
}
#define LINKS(name, params, args, before) \
    void __real_##name params __attribute__((weak)); \
    void __wrap_##name params { if (!cj_records()) return __real_##name args; Watch<Link> w; before; __real_##name args; w.tell(PC); }
LINKS(_ZNSt8__detail15_List_node_base7_M_hookEPS0_, (Link *x, Link *at), (x, at), w.add(x); near(w, at))
LINKS(_ZNSt8__detail15_List_node_base9_M_unhookEv, (Link *x), (x), near(w, x))
LINKS(_ZNSt8__detail15_List_node_base11_M_transferEPS0_S1_, (Link *at, Link *a, Link *b), (at, a, b), near(w, at); near(w, a); near(w, b))
LINKS(_ZNSt8__detail15_List_node_base10_M_reverseEv, (Link *x), (x), Link *p = x; for (int i = 0; i < 700; i++) { w.add(p); p = p->_M_next; if (p == x) break; })
LINKS(_ZNSt8__detail15_List_node_base4swapERS0_S1_, (Link *a, Link *b), (a, b), near(w, a); near(w, b))
}
#endif

// ---------------------------------------------------------------- output

// cout took the normal stdout before we could replace it. So we connect it again. A program that wants a quicker cout may not
// disconnect it: the output would be the same, but we would not see it.
#ifdef GNU_LIBRARY
__attribute__((constructor(102))) static void connect() {
    if (!cj_records()) return;
    typedef __gnu_cxx::stdio_sync_filebuf<char> Buffer;
    std::cout.rdbuf(new Buffer(stdout));
    std::cerr.rdbuf(new Buffer(stderr));
    std::clog.rdbuf(new Buffer(stderr));
}
#endif
extern "C" bool __real__ZNSt8ios_base15sync_with_stdioEb(bool);
extern "C" bool __wrap__ZNSt8ios_base15sync_with_stdioEb(bool yes) { return cj_records() ? true : __real__ZNSt8ios_base15sync_with_stdioEb(yes); }

// ---------------------------------------------------------------- exceptions

extern "C" void __interceptor___cxa_throw(void *, std::type_info *, void (*)(void *)) __attribute__((noreturn));
// This stands in front of the function of the C++ library, also for exceptions that the library throws itself.
extern "C" __attribute__((noreturn, visibility("default"))) void __cxa_throw(void *thing, std::type_info *type, void (*destroy)(void *)) {
    if (cj_records()) {
        int bad = 0;
        char *name = abi::__cxa_demangle(type->name(), 0, 0, &bad);
        std::string text = name ? name : type->name();
        free(name);
        void *at = thing;
        text += '\n';                                          // first line: the type. The rest: what it says
        if (typeid(std::exception).__do_catch(type, &at, 1)) text += static_cast<std::exception *>(at)->what();
        else if (*type == typeid(const char *)) text += *static_cast<const char **>(thing);
        else if (*type == typeid(std::string)) text += *static_cast<std::string *>(thing);
        else if (*type == typeid(int)) text += std::to_string(*static_cast<int *>(thing));
        cj_thrown(text.data(), text.size(), PC);
    }
    __interceptor___cxa_throw(thing, type, destroy);
}
extern "C" void *__real___cxa_begin_catch(void *);
extern "C" void *__wrap___cxa_begin_catch(void *thing) {
    cj_caught(*(uint64_t *)__builtin_frame_address(0), PC);
    return __real___cxa_begin_catch(thing);
}
