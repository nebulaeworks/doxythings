#include "shapes.h"

namespace multi {

Square::Square(double side) : side_(side) {}

double Square::area() const
{
    return side_ * side_;
}

// Kept apart from the declaration: an implementation note.
void Square::grow()
{
    side_ = side_ * 2;
}

} // namespace multi
