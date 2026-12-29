// Everything that touches a pin.
#pragma once
#include "RobotLogic.h"

void hardwareBegin();
Inputs hardwareRead();               // never blocks
void hardwareWrite(const Outputs& out);
