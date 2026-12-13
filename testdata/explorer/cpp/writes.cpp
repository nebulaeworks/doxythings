// What counts as a call that may change a field; see TestPossibleWrites.
#include <utility>
#include <vector>

namespace writes {

struct Inner {
    std::vector<int> list;
};

void bump(int& n);
void look(const int& n);
void copy(Inner value);

class Box {
  public:
    void fill() { items_.push_back(1); }
    std::vector<int> give() { return std::move(items_); }
    void nest() { inner_.list.push_back(2); }
    void reset() { count_ = 0; }
    void swap() { bump(count_); }
    int size() const { return static_cast<int>(items_.size()) + count_; }
    void quiet() {
        look(count_);
        copy(inner_);
        (void)items_.empty();
        target_->list.push_back(3);
    }

  private:
    std::vector<int> items_;
    Inner inner_;
    int count_ = 0;
    Inner* target_ = nullptr;
};

} // namespace writes
