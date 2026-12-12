// Fixture for the code explorer's clang adapter: one small translation unit
// that exercises every relation kind with a known, hand-checkable answer.
#include <memory>
#include <string>
#include <vector>

namespace shapes {

/** Anything that can report an area. */
class Shape {
public:
    virtual ~Shape() = default;
    virtual double area() const = 0;
};

class Circle : public Shape {
public:
    explicit Circle(double r) : radius_(r) {}
    double area() const override { return 3.14159 * radius_ * radius_; }
    void grow(double by) { radius_ += by; }

private:
    double radius_;
};

class Label {
public:
    explicit Label(std::string text) : text_(std::move(text)) {}
    const std::string& text() const { return text_; }

private:
    std::string text_;
};

class Canvas {
public:
    void add(std::unique_ptr<Shape> shape) { shapes_.push_back(std::move(shape)); }
    void setLabel(std::shared_ptr<Label> label) { label_ = std::move(label); }
    void observe(Circle* c) { watched_ = c; }
    void bind(Shape& s) { bound_ = &s; }
    double total() const {
        double sum = 0;
        for (const auto& s : shapes_) sum += s->area();
        return sum;
    }

private:
    std::vector<std::unique_ptr<Shape>> shapes_;
    std::shared_ptr<Label> label_;
    Circle* watched_ = nullptr;
    Shape* bound_ = nullptr;
    Label title_{"untitled"};
};

namespace {
int counter = 0;
int bump() { return ++counter; }
}  // namespace

std::unique_ptr<Shape> makeCircle(double r) {
    bump();
    return std::make_unique<Circle>(r);
}

/**
 * Draws a canvas with its label and reports the area covered.
 *
 * Adds a unit circle first, so the result is never zero:
 * @code
 *   double a = render(canvas, Label{"x"});
 * @endcode
 *
 * @param[in,out] canvas The canvas to draw on.
 * @param label The caption, copied.
 * @return The total area, plus the label's length.
 * @throws std::bad_alloc When the circle cannot be made.
 * @note Counts every call in @c counter.
 * @internal
 * The circle is made fresh each time;
 * caching it would save an allocation.
 */
double render(Canvas& canvas, Label label) {
    canvas.add(makeCircle(1.0));
    return canvas.total() + static_cast<double>(counter) + label.text().size();
}

/**
 * Doubles a value.
 * @tparam T Anything with a `+`.
 * @param value The value.
 * @return @c value + @c value.
 */
template <typename T>
T twice(T value) {
    return value + value;
}

#define MAKE_GETTER(name, value) \
    int name() { return value; }

MAKE_GETTER(generatedOne, 1)

double demo() {
    Canvas canvas;
    Circle* raw = new Circle(2.0);
    raw->grow(1.0);
    canvas.observe(raw);
    delete raw;
    return render(canvas, Label{"demo"}) + twice(1.5);
}

}  // namespace shapes
