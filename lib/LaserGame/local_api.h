#pragma once
#include <stdint.h>
#include <stddef.h>
#include <string.h>

namespace lasergame {
// USB transport v1. ASCII header, hex password, URL-encoded API body.
// Logs have no LG1 prefix. Each response echoes a nonzero request ID.
struct LocalRequest {
  uint32_t id = 0;
  char password[64] = {}, method[5] = {}, path[24] = {}, body[257] = {};
};
inline int hexDigit(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}
inline bool requestId(const char* text, uint32_t& id) {
  id = 0;
  if (!*text) return false;
  for (; *text; ++text) {
    if (*text < '0' || *text > '9' || id > (UINT32_MAX - uint32_t(*text - '0')) / 10) return false;
    id = id * 10 + uint32_t(*text - '0');
  }
  return id != 0;
}
inline bool parseLocalRequest(char* line, LocalRequest& result) {
  if (!line || strlen(line) > 511) return false;
  char* fields[7] = {};
  uint8_t count = 0;
  for (char* start = line; start && count < 7;) {
    fields[count++] = start;
    char* space = strchr(start, ' ');
    if (space && count == 7) return false;
    if (space) *space++ = 0;
    start = space;
  }
  if (count != 7 || strcmp(fields[0], "LG1") || strcmp(fields[1], "request") ||
      !requestId(fields[2], result.id) || strchr(fields[6], ' ')) return false;
  const size_t hexLength = strlen(fields[3]);
  if (hexLength < 2 || hexLength > 126 || hexLength % 2) return false;
  for (size_t i = 0; i < hexLength; i += 2) {
    const int high = hexDigit(fields[3][i]), low = hexDigit(fields[3][i + 1]);
    if (high < 0 || low < 0 || (high == 0 && low == 0)) return false;
    result.password[i / 2] = char(high * 16 + low);
  }
  if ((strcmp(fields[4], "GET") && strcmp(fields[4], "POST")) ||
      strlen(fields[5]) >= sizeof(result.path) || strlen(fields[6]) >= sizeof(result.body)) return false;
  strcpy(result.method, fields[4]); strcpy(result.path, fields[5]);
  if (strcmp(fields[6], "-")) strcpy(result.body, fields[6]);
  return true;
}
struct FormFields {
  char keys[3][12] = {}, values[3][193] = {};
  uint8_t count = 0;
  const char* get(const char* key) const {
    for (uint8_t i = 0; i < count; ++i) if (!strcmp(keys[i], key)) return values[i];
    return nullptr;
  }
};
inline bool decodeForm(const char* start, size_t length, char* output, size_t capacity) {
  size_t used = 0;
  for (size_t i = 0; i < length; ++i) {
    unsigned char c = start[i];
    if (c == '%') {
      if (i + 2 >= length) return false;
      const int high = hexDigit(start[i + 1]), low = hexDigit(start[i + 2]);
      if (high < 0 || low < 0) return false;
      c = uint8_t(high * 16 + low); i += 2;
    } else if (c == '+') c = ' ';
    if (c < 32 || c >= 127 || used + 1 >= capacity) return false;
    output[used++] = char(c);
  }
  output[used] = 0;
  return used != 0;
}
inline bool parseForm(const char* body, FormFields& form) {
  if (!body || !*body || strlen(body) > 256) return false;
  while (*body) {
    if (form.count == 3) return false;
    const char* end = strchr(body, '&'); if (!end) end = body + strlen(body);
    const char* equal = static_cast<const char*>(memchr(body, '=', size_t(end - body)));
    if (!equal || !decodeForm(body, size_t(equal - body), form.keys[form.count], 12) ||
        !decodeForm(equal + 1, size_t(end - equal - 1), form.values[form.count], 193)) return false;
    for (uint8_t i = 0; i < form.count; ++i) if (!strcmp(form.keys[i], form.keys[form.count])) return false;
    ++form.count;
    if (*end && !end[1]) return false;
    body = *end ? end + 1 : end;
  }
  return true;
}
} // namespace lasergame
