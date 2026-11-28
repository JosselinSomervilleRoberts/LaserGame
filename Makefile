CXX ?= c++
SANITIZERS ?= undefined
NODE ?= node
.PHONY: test
test:
	mkdir -p .build
	$(CXX) -std=c++11 -Wall -Wextra -Werror -pedantic -fsanitize=$(SANITIZERS) -g -Ilib/LaserGame tests/test_protocol.cpp -o .build/test_protocol
	.build/test_protocol
	$(NODE) scripts/embed-dashboard.mjs --check
	$(NODE) --test tests/dashboard.test.mjs
