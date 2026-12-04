CXX ?= c++
SANITIZERS ?= undefined
NODE ?= node
.PHONY: test
test:
	$(NODE) scripts/sync-equipment.mjs
	$(NODE) scripts/sync-lcd-icons.mjs
	mkdir -p .build
	$(CXX) -std=c++11 -Wall -Wextra -Werror -pedantic -fsanitize=$(SANITIZERS) -g -Ilib/LaserGame tests/test_protocol.cpp -o .build/test_protocol
	.build/test_protocol
	$(CXX) -std=c++11 -Wall -Wextra -Werror -pedantic -fsanitize=$(SANITIZERS) -g -Ilib/LaserGame tests/test_scoring.cpp -o .build/test_scoring
	.build/test_scoring
	$(CXX) -std=c++11 -Wall -Wextra -Werror -pedantic -fsanitize=$(SANITIZERS) -g -Ilib/LaserGame tests/test_local_api.cpp -o .build/test_local_api
	.build/test_local_api
	$(CXX) -std=c++11 -Wall -Wextra -Werror -pedantic -fsanitize=$(SANITIZERS) -g -Ilib/LaserGame tests/test_lifecycle.cpp -o .build/test_lifecycle
	.build/test_lifecycle
	$(CXX) -std=c++11 -Wall -Wextra -Werror -pedantic -fsanitize=$(SANITIZERS) -g -Ilib/LaserGame tests/test_lcd41.cpp -o .build/test_lcd41
	.build/test_lcd41
	$(CXX) -std=c++11 -Wall -Wextra -Werror -pedantic -fsanitize=$(SANITIZERS) -g -Ilib/LaserGame tests/test_team_menu.cpp -o .build/test_team_menu
	.build/test_team_menu
	$(CXX) -std=c++11 -Wall -Wextra -Werror -pedantic -fsanitize=$(SANITIZERS) -g -Ilib/LaserGame tests/test_sound_events.cpp -o .build/test_sound_events
	.build/test_sound_events
	$(CXX) -std=c++11 -Wall -Wextra -Werror -pedantic -fsanitize=$(SANITIZERS) -g -Ilib/LaserGame tests/test_command_forward.cpp -o .build/test_command_forward
	.build/test_command_forward
	$(CXX) -std=c++11 -Wall -Wextra -Werror -pedantic -fsanitize=$(SANITIZERS) -g -Ilib/LaserGame tests/test_runtime42.cpp -o .build/test_runtime42
	.build/test_runtime42
	$(CXX) -std=c++11 -Wall -Wextra -Werror -pedantic -fsanitize=$(SANITIZERS) -g -Ilib/LaserGame tests/test_policy43.cpp -o .build/test_policy43
	.build/test_policy43
	$(CXX) -std=c++11 -Wall -Wextra -Werror -pedantic -fsanitize=$(SANITIZERS) -g -Ilib/LaserGame tests/test_ir14.cpp -o .build/test_ir14
	.build/test_ir14
	$(CXX) -std=c++11 -Wall -Wextra -Werror -pedantic -fsanitize=$(SANITIZERS) -g -Ilib/LaserGame tests/test_start44.cpp -o .build/test_start44
	.build/test_start44
	uv run --locked python -m unittest discover -s tests -p 'test_*.py'
	$(NODE) --test --test-concurrency=4 --test-timeout=60000 tests/*.test.mjs
.PHONY: build ui test-ir-library
# pio run installs the pinned receiver library; this runs in the firmware CI job.
IR_LIB = .pio/libdeps/plastron/IRremoteESP8266
test-ir-library:
	mkdir -p .build
	$(CXX) -std=c++11 -DUNIT_TEST -D_IR_ENABLE_DEFAULT_=false -DDECODE_NEC=true -DSEND_NEC=true -DDECODE_HASH=true -Ilib/LaserGame -I$(IR_LIB)/src -I$(IR_LIB)/test tests/test_ir_library.cpp $(IR_LIB)/src/IRrecv.cpp $(IR_LIB)/src/IRsend.cpp $(IR_LIB)/src/IRtimer.cpp $(IR_LIB)/src/IRutils.cpp $(IR_LIB)/src/IRtext.cpp $(IR_LIB)/src/ir_NEC.cpp -o .build/test_ir_library
	.build/test_ir_library
build:
	uv run pio run
ui:
	$(NODE) scripts/preview.mjs
