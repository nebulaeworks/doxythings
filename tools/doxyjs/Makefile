# Developer shortcuts. The filter itself needs only "go build".

.PHONY: build test docs clean

# build compiles doxyjs into bin/.
build:
	go build -o bin/doxyjs .

# test runs every test; the Doxygen test needs doxygen on PATH.
test:
	go vet ./...
	go test ./...

# DOXYGO is the doxygo filter that lets Doxygen read this Go code
# (github.com/nebulaeworks/doxygo).
DOXYGO ?= $(shell command -v doxygo)

# docs builds doxyjs's own documentation into build/docs, with doxygo.
docs:
	@test -n "$(DOXYGO)" || { echo "doxygo not found: set DOXYGO to its path"; exit 1; }
	mkdir -p build/docs
	DOXYGO=$(abspath $(DOXYGO)) doxygen Doxyfile

# clean removes build output.
clean:
	rm -rf bin build
