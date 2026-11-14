# Developer shortcuts. The binary itself needs only "go build".

.PHONY: build test docs clean

# build compiles doxythings into bin/.
build:
	go build -o bin/doxythings ./cmd/doxythings

# test runs every test; the end-to-end test needs doxygen on PATH.
test:
	go vet ./...
	go test ./...

# DOXYGO is the doxygo filter that lets Doxygen read Go
# (github.com/nebulaeworks/doxygo). By default it is the version pinned in
# go.mod as a tool; override it to use another build, e.g.
# make docs DOXYGO=../doxygo/bin/doxygo.
DOXYGO ?= $(shell go tool -n doxygo)

# docs builds this repository's own Doxygen documentation into build/docs.
docs:
	mkdir -p build/docs
	DOXYGO=$(abspath $(DOXYGO)) doxygen Doxyfile

# clean removes build output.
clean:
	rm -rf bin build
