#include "shapes.h"

namespace multi {

double broken(const Square& a)
{
    return a.area() + missing();
}

} // namespace multi
