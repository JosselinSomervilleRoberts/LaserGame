#pragma once
#include <stdint.h>
namespace lasergame {
// Full-strength LED primaries/mixes: no muted brown, navy or olive defaults.
// These are display choices, never physical factory hues or team identities.
inline uint32_t ledTeamColor(uint8_t id){
  switch(id){
    case 0:return 0xff00aa;case 1:return 0xff0000;case 2:return 0x0000ff;case 3:return 0x00ff00;
    case 4:return 0xffff00;case 5:return 0xff00ff;case 6:return 0xff4000;case 7:return 0x00ffff;
    case 8:return 0x00ff80;case 9:return 0x80ff00;case 10:return 0x0040ff;case 11:return 0xff0040;
    case 12:return 0xffc000;case 13:return 0xff6040;case 14:return 0x8000ff;case 15:return 0xffffff;
    default:return 0;
  }
}
inline const char* ledTeamName(uint8_t id){
  switch(id){
    case 0:return "PINK";case 1:return "RED";case 2:return "BLUE";case 3:return "GREEN";
    case 4:return "YELLOW";case 5:return "PURPLE";case 6:return "ORANGE";case 7:return "CYAN";
    case 8:return "AQUA";case 9:return "LIME";case 10:return "AZURE";case 11:return "ROSE";
    case 12:return "GOLD";case 13:return "CORAL";case 14:return "VIOLET";case 15:return "WHITE";
    default:return nullptr;
  }
}
}
