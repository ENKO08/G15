#include "Hardware.h"

#include <Arduino.h>

#if !defined(CONFIG_IDF_TARGET_ESP32S3)
#error "Choose Tools > Board > esp32 > ESP32S3 Dev Module"
#endif
#if ESP_ARDUINO_VERSION_MAJOR < 3
#error "Update the 'esp32 by Espressif Systems' boards package to version 3 or newer"
#endif

// ---------------------------------------------------------------- PWM

// Channels 0 and 1 share a timer, so the motors get one and the servo gets another.
static constexpr int MOTOR_HZ = 20000, MOTOR_BITS = 10;  // above hearing
static constexpr int SERVO_HZ = 50, SERVO_BITS = 14;

static void writeMotor(float duty, bool reversed, int pwm, int in1, int in2) {
  duty = constrain(duty, -DUTY_CAP, DUTY_CAP);  // the last guard for the motor voltage
  if (reversed) duty = -duty;
  // Both inputs HIGH is the TB6612FNG's short brake.
  digitalWrite(in1, duty >= 0 ? HIGH : LOW);
  digitalWrite(in2, duty <= 0 ? HIGH : LOW);
  ledcWrite(pwm, (uint32_t)(fabsf(duty) / 100.0f * (1 << MOTOR_BITS)));
}

static void writeServo(float degrees) {
  const float us = SERVO_MIN_US + constrain(degrees, 0.0f, 180.0f) / 180.0f * (SERVO_MAX_US - SERVO_MIN_US);
  ledcWrite(PIN_SERVO, (uint32_t)(us * SERVO_HZ / 1000000.0f * (1 << SERVO_BITS)));
}

// ---------------------------------------------------------------- HC-SR04

static volatile uint32_t echoRoseUs, echoWidthUs;
static volatile bool echoRose, echoDone;

static void IRAM_ATTR onEcho() {
  const uint32_t now = micros();
  if (digitalRead(PIN_ECHO)) {
    echoRoseUs = now;
    echoRose = true;
  } else if (echoRose) {
    echoWidthUs = now - echoRoseUs;
    echoDone = true;
  }
}

static constexpr float NOTHING = 999;  // longer than any real reading
static float recent[3] = {NOTHING, NOTHING, NOTHING};
static int misses = 99;  // not trusted until it answers

static void addReading(float cm) {
  recent[0] = recent[1];
  recent[1] = recent[2];
  recent[2] = cm;
  misses = 0;
}

static void updateSonar(uint32_t ms) {
  static uint32_t lastPing = 0, stuckSince = 0;
  if (ms - lastPing < SONAR_PERIOD_MS) return;
  lastPing = ms;

  // Some copies hold Echo high for up to 200 ms when nothing is in range. Wait for it to finish.
  if (digitalRead(PIN_ECHO)) {
    if (!stuckSince) stuckSince = ms;
    if (ms - stuckSince > 400) misses = 99;
    return;
  }
  stuckSince = 0;

  if (echoDone) {
    const float cm = echoWidthUs / 58.0f;
    addReading(cm > 300 ? NOTHING : cm);
  } else if (misses < 99) {
    misses++;
  }

  echoRose = false;
  echoDone = false;
  digitalWrite(PIN_TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(PIN_TRIG, LOW);
}

// One short reading is enough to stop. One long reading is not enough to drive on,
// because the middle of the last three is still short.
static float distance() {
  const float a = recent[0], b = recent[1], c = recent[2];
  const float middle = max(min(a, b), min(max(a, b), c));
  return min(middle, c);
}

// ---------------------------------------------------------------- Interface

void hardwareBegin() {
  pinMode(PIN_STBY, OUTPUT);
  digitalWrite(PIN_STBY, LOW);  // motor driver off
  for (int pin : {PIN_AIN1, PIN_AIN2, PIN_BIN1, PIN_BIN2, PIN_TRIG}) {
    pinMode(pin, OUTPUT);
    digitalWrite(pin, LOW);
  }
  ledcAttachChannel(PIN_PWMA, MOTOR_HZ, MOTOR_BITS, 0);
  ledcAttachChannel(PIN_PWMB, MOTOR_HZ, MOTOR_BITS, 1);
  ledcAttachChannel(PIN_SERVO, SERVO_HZ, SERVO_BITS, 2);
  hardwareWrite(Outputs());  // brake, hatch closed

  for (int pin : PIN_IR) pinMode(pin, INPUT_PULLUP);
  pinMode(PIN_ECHO, INPUT);
  attachInterrupt(digitalPinToInterrupt(PIN_ECHO), onEcho, CHANGE);
  digitalWrite(PIN_STBY, HIGH);
}

Inputs hardwareRead() {
  Inputs in;
  in.ms = millis();
  for (int i = 0; i < 5; i++) in.black[i] = (digitalRead(PIN_IR[i]) == HIGH) == IR_BLACK_IS_HIGH;
  updateSonar(in.ms);
  const float cm = distance();
  in.sonarOk = misses < 5;
  in.distanceCm = cm == NOTHING ? -1 : cm;
  return in;
}

void hardwareWrite(const Outputs& out) {
  writeMotor(out.left, LEFT_REVERSED, PIN_PWMA, PIN_AIN1, PIN_AIN2);
  writeMotor(out.right, RIGHT_REVERSED, PIN_PWMB, PIN_BIN1, PIN_BIN2);
  writeServo(out.servo);
}
