// Keep the sketch path stable, but compile it as ordinary C++ with declarations.
#include <Arduino.h>
#include <radio.h>
void startGame(uint16_t match,uint32_t baseline);
void recupererParametres();
void sendParametersCibles();
void verifierConnexion();
void handleValidatedGameMessage(const lasergame::Received& event);
void estTouche(uint8_t,uint8_t,uint8_t,uint8_t,uint8_t);
namespace lasergame {struct GameDescriptor;}
bool stopperPartie(uint32_t ticket=0,const lasergame::GameDescriptor* terminal=nullptr);
long chooseValue(String,int,long,String);
bool chooseBinary(String,bool);
bool checkButtonPress(int);
bool checkButtonPressed(int);
void perdreUneVie(uint8_t,uint8_t,bool);
void mourir(uint8_t,uint8_t,bool,uint8_t);
void menuCode();
void chooseCheats();
#include "../gun/gun.ino"
