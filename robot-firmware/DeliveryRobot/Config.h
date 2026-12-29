// Every setting you may need to change is in this file.
#pragma once
#include <stdint.h>

// ---------------------------------------------------------------- Hatch
// HATCH_SINGLE   one hatch, as in the project plan. It opens at every station.
// HATCH_DOUBLE   two compartments, as in the 3D demo. Station A opens the
//                front hatch (0 degrees), Station B opens the rear one (180).
// The servo rests at 90 degrees in both, so the horn is fitted the same way.
#define HATCH_SINGLE 1
#define HATCH_DOUBLE 2
#ifndef HATCH_MODE
#define HATCH_MODE HATCH_SINGLE  // <- change this line to HATCH_DOUBLE for two hatches
#endif

constexpr float SERVO_CLOSED = 90;
constexpr float SERVO_FRONT_OPEN = 0;   // the only hatch in HATCH_SINGLE
constexpr float SERVO_REAR_OPEN = 180;  // used only in HATCH_DOUBLE
constexpr float SERVO_SPEED = 180;      // degrees per second
constexpr int SERVO_MIN_US = 500;       // pulse for 0 degrees
constexpr int SERVO_MAX_US = 2400;      // pulse for 180 degrees

constexpr uint32_t HATCH_WAIT_MS = 700;    // stand still before opening
constexpr uint32_t HATCH_OPEN_MS = 4000;   // time to open and let the parcel out
constexpr uint32_t HATCH_CLOSE_MS = 1000;  // time to close before driving off

// ---------------------------------------------------------------- Wi-Fi
// The robot makes its own network. Join it, then open http://192.168.4.1
constexpr char WIFI_NAME[] = "Group15-Robot";
constexpr char WIFI_PASSWORD[] = "deliver15";  // at least 8 characters
constexpr int WIFI_CHANNEL = 6;

// ---------------------------------------------------------------- Pins (project plan, page 2)
constexpr int PIN_IR[5] = {4, 5, 6, 7, 8};  // IR 1 (far left) to IR 5 (far right)
constexpr int PIN_TRIG = 9;
constexpr int PIN_ECHO = 10;  // through the 1k / 2k divider
constexpr int PIN_SERVO = 16;
constexpr int PIN_PWMA = 11;  // left motors
constexpr int PIN_AIN1 = 12;
constexpr int PIN_AIN2 = 13;
constexpr int PIN_PWMB = 17;  // right motors
constexpr int PIN_BIN1 = 14;
constexpr int PIN_BIN2 = 21;
constexpr int PIN_STBY = 18;

// ---------------------------------------------------------------- Wiring fixes
constexpr bool LEFT_REVERSED = false;     // true if the left wheels run backwards
constexpr bool RIGHT_REVERSED = false;    // true if the right wheels run backwards
constexpr bool IR_BLACK_IS_HIGH = true;   // most TCRT5000 boards give HIGH on black

// ---------------------------------------------------------------- Driving (duty in %)
constexpr float DUTY_CAP = 70;      // about 6 V average from a full 8.4 V pack. Do not raise.
constexpr float DUTY_RAMP = 500;    // fastest change, % per second, to limit current spikes
constexpr float DUTY_MANUAL = 50;
constexpr float DUTY_MANUAL_TURN = 45;

// Starting values. The dashboard's Tuning panel changes them and saves them on the robot.
constexpr float DEFAULT_CRUISE = 35;
constexpr float DEFAULT_KP = 11;    // steering per sensor position off centre
constexpr float DEFAULT_KD = 0.15;  // damping

constexpr float STEER_SMOOTH_S = 0.06;
constexpr uint32_t LINE_LOST_MS = 1500;    // search this long, then stop
constexpr uint32_t MANUAL_TIMEOUT_MS = 400;  // stop if the phone goes quiet

// ---------------------------------------------------------------- Stations
constexpr int STATION_COUNT = 3;  // 0 Home, 1 Station A, 2 Station B, in driving order
constexpr int QUEUE_MAX = 6;
constexpr uint32_t STATION_DEBOUNCE_MS = 25;  // all five black this long is a cross-line
constexpr uint32_t STATION_REARM_MS = 250;    // off the line this long before the next one
constexpr uint32_t ALL_BLACK_FAULT_MS = 1200; // much longer than a cross-line: robot lifted

// ---------------------------------------------------------------- Obstacles (cm)
constexpr float STOP_CM = 18;
constexpr float RESUME_CM = 25;
constexpr uint32_t RESUME_MS = 700;  // path must stay clear this long
constexpr float MANUAL_STOP_CM = 15;
constexpr uint32_t SONAR_PERIOD_MS = 60;

constexpr uint32_t CONTROL_PERIOD_US = 5000;  // 200 times a second
