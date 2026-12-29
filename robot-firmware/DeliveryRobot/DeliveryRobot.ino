/*
 * COE 381 Project C2: Autonomous Delivery Robot (Group 15)
 *
 * Board:     ESP32S3 Dev Module, "esp32 by Espressif Systems" boards package
 * Libraries: none to install
 * Settings:  change them in Config.h
 *
 * RobotLogic   decides what to do: line following, stations, obstacles, hatch
 * Hardware     talks to the pins: IR array, HC-SR04, TB6612FNG, SG90
 * Dashboard    Wi-Fi network, web page and WebSocket
 * BenchTest    checks one part at a time from the Serial Monitor
 */
#include <esp_system.h>
#include <esp_task_wdt.h>

#include "BenchTest.h"
#include "Config.h"
#include "Dashboard.h"
#include "Hardware.h"
#include "RobotLogic.h"

static Robot robot;

void setup() {
  hardwareBegin();  // first, so the motors are held off while the rest starts
  Serial.begin(115200);

  // After a crash or a battery dip the robot could be anywhere on the track.
  // On a normal start it is assumed to be at Home.
  switch (esp_reset_reason()) {
    case ESP_RST_BROWNOUT:
    case ESP_RST_PANIC:
    case ESP_RST_INT_WDT:
    case ESP_RST_TASK_WDT:
    case ESP_RST_WDT:
      robot.positionLost("Restarted unexpectedly. Check the battery, then set where the robot is.");
      break;
    default:
      break;
  }

  dashboardBegin(robot);
  benchTestBegin();
  enableLoopWDT();  // restarts the board if loop() ever hangs
}

void loop() {
  static uint32_t lastUs = micros();
  if (micros() - lastUs < CONTROL_PERIOD_US) {
    delay(1);
    return;
  }
  lastUs = micros();

  const Inputs in = hardwareRead();

  if (benchTestRun(in, robot)) return;  // a bench test has the motors

  dashboardLock();
  const Outputs out = robot.update(in);
  dashboardUnlock();

  hardwareWrite(out);
}
