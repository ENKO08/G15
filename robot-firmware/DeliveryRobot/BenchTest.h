// Checks one part at a time from the Serial Monitor (115200 baud). Send h for the list.
#pragma once
#include "RobotLogic.h"

void benchTestBegin();
bool benchTestRun(const Inputs& in, Robot& robot);  // true while a test is driving the outputs
