// Wi-Fi network, web page and WebSocket.
#pragma once
#include "RobotLogic.h"

void dashboardBegin(Robot& robot);

// The web server runs on the other core, so hold this lock while using the robot.
void dashboardLock();
void dashboardUnlock();
