package shop.util;

public final class Money { private Money() { } public static final double RATE = 1.5; public static int made = 0; public static int cents(double x) { return (int) Math.round(x * 100); } }
