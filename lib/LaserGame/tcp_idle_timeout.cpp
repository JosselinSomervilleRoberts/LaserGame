#include <ESPAsyncTCP.h>
#include "power_policy.h"

extern "C" void __real__ZN11AsyncClient12setRxTimeoutEj(AsyncClient*,uint32_t);

// ESPAsyncWebServer 3.6.0 disables RX expiry immediately before _respond(),
// after the API handler has bounded the client. Keep the native timer enabled
// for basic/deferred replies too, including sockets with no send space/ACKs.
// ACK activity still renews it in ESPAsyncTCP; explicit nonzero limits survive.
extern "C" void __wrap__ZN11AsyncClient12setRxTimeoutEj(AsyncClient* client,uint32_t seconds) {
  __real__ZN11AsyncClient12setRxTimeoutEj(client,seconds?seconds:lasergame::kHttpIdleSeconds);
}
