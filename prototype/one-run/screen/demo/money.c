#include "bill.h"
int discount(int total) { return total > 300 ? total - total / 10 : total; }
