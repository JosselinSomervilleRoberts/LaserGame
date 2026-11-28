// Keep the sketch path stable, but compile it as ordinary C++ with declarations.
#include <Arduino.h>
#include <radio.h>
void startGame();
void recupererParametres();
void sendParametersCibles();
void verifierConnexion();
void handleValidatedGameMessage(const lasergame::Received& event);
void estTouche(uint8_t,uint8_t,uint8_t,uint8_t,uint8_t);
void avoirTuerQqn(uint8_t,uint8_t,uint8_t);
void stopperPartie();
long chooseValue(String,int,long,String);
bool chooseBinary(String,bool);
bool checkButtonPress(int);
bool checkButtonPressed(int);
void perdreUneVie(uint8_t,uint8_t,bool);
void mourir(uint8_t,uint8_t,bool,uint8_t);
void menuAdmin();
void menuCode();
void chooseCheats();
void doom();
#include "../gun/gun.ino"
