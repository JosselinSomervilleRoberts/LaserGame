#pragma once
#include <LittleFS.h>
#include <MD5Builder.h>
#include "local_api.h"
extern "C" uint32_t _FS_start, _FS_end;
namespace lasergame {
struct ImageMeta { uint32_t bytes=0; char md5[33]={}; };
class ImageCache {
 public:
  static constexpr size_t kMaxBinaryChunk=1024;
  bool mounted=false, receiving=false, initializing=false;
  uint32_t received=0, expected=0;
  const char* error="";
  bool busy() const {return receiving||initializing;}
  bool begin() {
    LittleFSConfig config; config.setAutoFormat(false); LittleFS.setConfig(config);
    mounted=LittleFS.begin(); return mounted;
  }
  void service() {
    if(!initializing)return;
    uint32_t block[128];
    const uint32_t end=uint32_t(&_FS_end)-0x40200000;
    for(uint8_t i=0;i<8 && scanAt<end;++i) {
      if(!ESP.flashRead(scanAt,block,sizeof(block))) {initializing=false;fail("Cannot inspect cache storage");return;}
      for(auto value:block)if(value!=UINT32_MAX) {initializing=false;fail("Cache storage is not blank; recover files before initializing");return;}
      scanAt+=sizeof(block);
    }
    if(scanAt<end)return;
    // Format only verified erased storage, from loop context (never TCP callback).
    if(!LittleFS.format() || !LittleFS.begin()) {initializing=false;fail("Cache initialization failed");return;}
    if(cancelled)return;
    mounted=true;initializing=false;openUpload();
  }
  static bool kindValid(const char* kind) { return kind && (!strcmp(kind,"gun") || !strcmp(kind,"target")); }
  static String path(const char* kind) { return String("/lg-")+kind+".bin"; }
  bool metadata(const char* kind, ImageMeta& meta) {
    if (!mounted || !kindValid(kind)) return false;
    File f=LittleFS.open(path(kind)+".meta","r");
    return f && f.read(reinterpret_cast<uint8_t*>(&meta),sizeof(meta))==sizeof(meta) &&
      meta.bytes>=4096 && meta.bytes<=900000 && meta.md5[32]==0 && strlen(meta.md5)==32 &&
      LittleFS.exists(path(kind)) && LittleFS.open(path(kind),"r").size()==meta.bytes;
  }
  bool start(const char* kind,const char* size,const char* md5) {
    if (receiving || initializing) {error="An image upload is already in progress";return false;}
    uint32_t bytes;
    if (!kindValid(kind) || !size || !requestId(size,bytes) || bytes<4096 || bytes>900000 || !md5 || strlen(md5)!=32) return fail("Invalid image manifest");
    for (uint8_t i=0;i<32;++i) if (hexDigit(md5[i])<0) return fail("Invalid image digest");
    strcpy(role,kind);strcpy(digest,md5);expected=bytes;received=0;error="";cancelled=false;
    if(!mounted) {scanAt=uint32_t(&_FS_start)-0x40200000;initializing=true;return true;}
    return openUpload();
  }
  bool chunk(const char* offset,const char* hex) {
    uint32_t at=0;
    if (!receiving || !offset || (strcmp(offset,"0") && !requestId(offset,at)) || at!=received || !hex) return fail("Image offset mismatch; upload halted");
    const size_t length=strlen(hex);
    if (!length || length%2 || length>192 || received+length/2>expected) return fail("Invalid image chunk");
    uint8_t bytes[96];
    for (size_t i=0;i<length;i+=2) { const int a=hexDigit(hex[i]),b=hexDigit(hex[i+1]); if (a<0||b<0) return fail("Invalid image chunk"); bytes[i/2]=a*16+b; }
    return chunkBytes(at,bytes,length/2);
  }
  bool chunkBytes(uint32_t at,const uint8_t* bytes,size_t length) {
    if(!receiving||at!=received)return fail("Image offset mismatch; upload halted");
    if(!bytes||!length||length>kMaxBinaryChunk||received>expected||length>expected-received)return fail("Invalid image chunk");
    if (!received && bytes[0]!=0xe9) return fail("Not an ESP8266 firmware image");
    if (file.write(bytes,length)!=length) return fail("Cache write failed");
    hash.add(bytes,length);received+=length;return true;
  }
  bool finish() {
    if (!receiving || received!=expected) return fail("Incomplete image");
    hash.calculate(); file.close(); receiving=false;
    if (!hash.toString().equalsIgnoreCase(digest)) return fail("Image digest mismatch");
    if (!LittleFS.rename("/lg-upload.tmp",path(role))) return fail("Cache commit failed");
    ImageMeta meta; meta.bytes=expected; strcpy(meta.md5,digest);
    File m=LittleFS.open(path(role)+".meta","w");
    if (!m || m.write(reinterpret_cast<const uint8_t*>(&meta),sizeof(meta))!=sizeof(meta)) return fail("Manifest commit failed");
    m.close(); return true;
  }
  File open(const char* kind) { return LittleFS.open(path(kind),"r"); }
  void cancel() {
    if(receiving)file.close();
    receiving=false;initializing=false;cancelled=true;
    if(mounted)LittleFS.remove("/lg-upload.tmp");
  }
 private:
  uint32_t scanAt=0;
  bool cancelled=false;
  bool openUpload() {
    FSInfo info{};
    LittleFS.remove(path(role));LittleFS.remove(path(role)+".meta");LittleFS.remove("/lg-upload.tmp");
    if(!LittleFS.info(info) || info.totalBytes-info.usedBytes<expected+8192)return fail("Not enough flash cache space for role images");
    file=LittleFS.open("/lg-upload.tmp","w");if(!file)return fail("Cannot create image cache");
    hash.begin();receiving=true;return true;
  }
  File file;
  MD5Builder hash;
  char role[8]={},digest[33]={};
  bool fail(const char* message) { error=message; if (receiving) { file.close(); receiving=false; } return false; }
};
}
