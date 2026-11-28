CXX ?= c++
SANITIZERS ?= undefined
NODE ?= node
.PHONY: test
test:
	mkdir -p .build
	$(CXX) -std=c++11 -Wall -Wextra -Werror -pedantic -fsanitize=$(SANITIZERS) -g -Ilib/LaserGame tests/test_protocol.cpp -o .build/test_protocol
	.build/test_protocol
	$(CXX) -std=c++11 -Wall -Wextra -Werror -pedantic -fsanitize=$(SANITIZERS) -g -Ilib/LaserGame tests/test_scoring.cpp -o .build/test_scoring
	.build/test_scoring
	$(NODE) --test tests/*.test.mjs
.PHONY: build ui
build:
	uv run pio run
ui:
	$(NODE) scripts/preview.mjs
