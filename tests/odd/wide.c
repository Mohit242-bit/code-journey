#include <stdio.h>
#include <wchar.h>
#include <locale.h>
int main(void) {
    setlocale(LC_ALL, "C.UTF-8");
    wchar_t w[] = L"gr\u00fcn";
    wprintf(L"%ls %d\n", w, (int)wcslen(w));
    return 0;
}
