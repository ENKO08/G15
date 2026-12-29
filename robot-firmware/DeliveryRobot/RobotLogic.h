// The robot's decisions. Plain C++ with no Arduino calls, so it can be tested on a computer.
#pragma once
#include <stdint.h>

#include "Config.h"

enum class Status { Idle, EnRoute, Obstacle, Unloading, Manual };

struct Inputs {
  uint32_t ms = 0;
  bool black[5] = {};     // true over the tape, [0] is far left
  bool sonarOk = false;   // the HC-SR04 is answering
  float distanceCm = -1;  // -1 when nothing is in range
};

struct Outputs {
  float left = 0, right = 0;  // duty in %, negative is backwards
  float servo = SERVO_CLOSED;
};

struct Tuning {
  float cruise = DEFAULT_CRUISE, kp = DEFAULT_KP, kd = DEFAULT_KD;
};

class Robot {
 public:
  Outputs update(const Inputs& in);

  // Commands from the dashboard. Each returns false if it was refused, and message() says why.
  bool addStop(int station);
  void stop();  // cancels the run
  void setManual(bool on);
  void drive(char direction);  // F B L R S, repeat while the button is held
  bool setPosition(int station);
  bool setTuning(const Tuning& t);
  void positionLost(const char* why);

  Status status() const { return status_; }
  const char* message() const { return message_; }
  int target() const { return queued_ ? queue_[0] : -1; }
  int queued() const { return queued_; }
  int queueAt(int i) const { return queue_[i]; }
  int lastStation() const { return last_; }
  bool positionKnown() const { return known_; }
  const Tuning& tuning() const { return tuning_; }
  const Inputs& inputs() const { return in_; }
  const Outputs& outputs() const { return out_; }

 private:
  void depart();
  void fault(const char* why);
  bool stationPassed(float dt);
  void followLine(float dt, float& left, float& right);
  void removeFirstStop();
  void enter(Status s);

  Inputs in_;
  Outputs out_;
  Tuning tuning_;
  Status status_ = Status::Idle;
  const char* message_ = "Ready at Home.";
  bool started_ = false;
  uint32_t enteredMs_ = 0;

  int queue_[QUEUE_MAX + 1] = {};  // one spare place for the trip Home
  int queued_ = 0;
  int last_ = 0;
  bool known_ = true;
  bool arrived_ = false;

  bool armed_ = false;
  float blackS_ = 0, clearS_ = 0, whiteS_ = 0;
  float error_ = 0, smooth_ = 0;
  float openS_ = 0;

  char direction_ = 'S';
  uint32_t driveMs_ = 0;
};
