#include <ESPAsyncTCP.h>

// ESPAsyncWebServer 3.6.0 frees temporary response buffers after write().
// ESPAsyncTCP 2.0.0 defaults to referencing those buffers, so queued TCP data
// can be overwritten by the next allocation. Keep the SDK queue's own copy.
extern "C" size_t __wrap__ZN11AsyncClient5writeEPKcjh(AsyncClient* client,const char* bytes,size_t count,uint8_t flags) {
  const size_t queued=client->add(bytes,count,flags|ASYNC_WRITE_FLAG_COPY);
  // tcp_output can fail after tcp_write has queued the bytes. Returning zero
  // then would make the response resend and duplicate data already queued.
  if(queued)client->send();
  return queued;
}
