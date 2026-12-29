#include "BenchTest.h"

#include <Arduino.h>

#include "Dashboard.h"
#include "Hardware.h"

static constexpr float TEST_DUTY = 40;
static constexpr uint32_t TEST_MS = 1500;

static bool printing = false;
static bool testing = false;
static uint32_t testStart = 0;
static Outputs testOut;

static void help() {
  Serial.println();
  Serial.println("Bench tests. Lift the wheels off the table first.");
  Serial.println("  p  print the sensors, p again to stop");
  Serial.println("  1  left wheels forward     2  left wheels back");
  Serial.println("  3  right wheels forward    4  right wheels back");
  Serial.println("  5  open the hatch (0 degrees)");
#if HATCH_MODE == HATCH_DOUBLE
  Serial.println("  6  open the rear hatch (180 degrees)");
#endif
  Serial.println("  x  stop everything");
}

static void start(const char* name, float left, float right, float servo, uint32_t ms) {
  Serial.println(name);
  testOut.left = left;
  testOut.right = right;
  testOut.servo = servo;
  testStart = ms;
  testing = true;
}

static void printSensors(const Inputs& in) {
  static uint32_t last = 0;
  if (in.ms - last < 250) return;
  last = in.ms;
  Serial.print("IR 1-5: ");
  for (bool b : in.black) Serial.print(b ? "BLACK " : "white ");
  if (!in.sonarOk) Serial.println("  Distance: sensor not answering");
  else if (in.distanceCm < 0) Serial.println("  Distance: nothing in range");
  else Serial.printf("  Distance: %.1f cm\n", in.distanceCm);
}

void benchTestBegin() { help(); }

bool benchTestRun(const Inputs& in, Robot& robot) {
  dashboardLock();
  const bool idle = robot.status() == Status::Idle;
  dashboardUnlock();

  while (Serial.available()) {
    const char c = Serial.read();
    if (c == 'x') {
      testing = false;
      dashboardLock();
      robot.stop();
      dashboardUnlock();
      Serial.println("Stopped");
    } else if (c == 'p') {
      printing = !printing;
    } else if (c == 'h') {
      help();
    } else if (c >= '1' && c <= '6' && !idle) {
      Serial.println("Stop the robot first (x), and leave Manual mode on the dashboard.");
    } else if (c == '1') {
      start("Left wheels forward", TEST_DUTY, 0, SERVO_CLOSED, in.ms);
    } else if (c == '2') {
      start("Left wheels back", -TEST_DUTY, 0, SERVO_CLOSED, in.ms);
    } else if (c == '3') {
      start("Right wheels forward", 0, TEST_DUTY, SERVO_CLOSED, in.ms);
    } else if (c == '4') {
      start("Right wheels back", 0, -TEST_DUTY, SERVO_CLOSED, in.ms);
    } else if (c == '5') {
      start("Hatch open", 0, 0, SERVO_FRONT_OPEN, in.ms);
#if HATCH_MODE == HATCH_DOUBLE
    } else if (c == '6') {
      start("Rear hatch open", 0, 0, SERVO_REAR_OPEN, in.ms);
#endif
    }
  }

  if (printing) printSensors(in);

  // A command from the dashboard takes over from a test.
  if (testing && (!idle || in.ms - testStart > TEST_MS)) testing = false;
  if (testing) hardwareWrite(testOut);
  return testing;
}
