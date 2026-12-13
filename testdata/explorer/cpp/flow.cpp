// Control flow of every kind, for the flowchart and the metrics.

namespace flow {

int g(int);

int every(int x)
{
    if (int y = g(x); y > 2) {
        x = 1;
    } else if (x) {
        x = 2;
    } else {
        x = 3;
    }
    for (int i = 0; i < x; ++i) {
        if (i == 3)
            continue;
        if (i == 4)
            break;
    }
    int a[3] = {1, 2, 3};
    for (int v : a)
        x += v;
    while (x > 0 && x < 9)
        --x;
    do {
        x++;
    } while (x < 3);
    switch (x) {
    case 1:
    case 2:
        x = 5;
        break;
    case 3:
        x = 6;
    default:
        return 0;
    }
    try {
        g(1);
    } catch (int e) {
        throw;
    } catch (...) {
    }
    auto twice = [&](int z) { if (z) return 1; return 2; };
    return x ? twice(x) : 0;
}

int straight(int x)
{
    int y = x + 1;
    y *= 2;
    return y;
}

} // namespace flow

#define CHECK(c) do { if (!(c)) throw 1; } while (false)

namespace flow {

int checked(int x)
{
    CHECK(x > 0);
    CHECK(x < 9);
    if (x == 3)
        return 1;
    return 0;
}

} // namespace flow
