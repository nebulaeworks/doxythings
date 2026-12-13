#pragma once

namespace multi {

/// A shape with an area.
class Square {
public:
    explicit Square(double side);
    /// The area of the square.
    double area() const;
    /// Doubles the side.
    void grow();

private:
    double side_;
};

double total(const Square& a, const Square& b);

} // namespace multi
