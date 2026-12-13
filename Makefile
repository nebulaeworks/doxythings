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

# DOXYJS is the doxyjs filter that lets Doxygen read the explorer's JavaScript
# (tools/doxyjs); override it to use another build.
DOXYJS ?= $(CURDIR)/tools/doxyjs/bin/doxyjs

.PHONY: docs-web test-web smoke-web

# docs-web builds the explorer JavaScript's Doxygen documentation into
# build/docs-web, with doxyjs; namespaces follow the directories of web/src.
docs-web:
	$(MAKE) -C tools/doxyjs build
	mkdir -p build/docs-web
	cd internal/explorer/web && DOXYJS=$(DOXYJS) DOXYJS_ROOT=$(CURDIR)/internal/explorer/web/src doxygen Doxyfile

# test-web runs the explorer's JavaScript unit tests with Node's own runner.
test-web:
	cd internal/explorer/web && node --test test/*.test.js

# smoke-web builds the fixture explorer site, with its code and a small
# coverage report, and drives it in headless Chromium; screenshots go to
# build/smoke.
smoke-web: build
	bin/doxythings explore --graph internal/explorer/web/testdata/fixture.graph.json \
		--tagfile internal/explorer/web/testdata/fixture.tag --docs docs \
		--sources testdata/explorer/cpp --coverage internal/explorer/web/testdata/fixture.lcov \
		-o build/smoke-site
	node internal/explorer/web/test/smoke.mjs build/smoke-site build/smoke
