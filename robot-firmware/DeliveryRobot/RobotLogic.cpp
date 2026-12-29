#include "RobotLogic.h"

static float clampf(float v, float lo, float hi) { return v < lo ? lo : v > hi ? hi : v; }

static float approach(float now, float goal, float step) {
  return now + clampf(goal - now, -step, step);
}

static int countBlack(const Inputs& in) {
  int n = 0;
  for (bool b : in.black) n += b;
  return n;
}

// ---------------------------------------------------------------- Commands

bool Robot::addStop(int station) {
  if (station < 0 || station >= STATION_COUNT) return false;
  if (status_ == Status::Manual) {
    message_ = "Switch to Auto first.";
    return false;
  }
  if (!known_) {
    message_ = "Put the robot just past a station line and set where it is.";
    return false;
  }
  // The trip Home at the end is automatic, so a new stop goes in before it.
  const int stops = (queued_ && queue_[queued_ - 1] == 0) ? queued_ - 1 : queued_;
  if (stops && queue_[stops - 1] == station) {
    message_ = "That is already the last stop.";
    return false;
  }
  if (stops >= QUEUE_MAX) {
    message_ = "The queue is full.";
    return false;
  }
  queued_ = stops;
  if (station != 0) queue_[queued_++] = station;
  queue_[queued_++] = 0;
  if (status_ == Status::Idle) depart();
  return true;
}

void Robot::depart() {
  message_ = "Following the line.";
  // Standing on a line now? Then it is the one we already know about.
  armed_ = countBlack(in_) < 5;
  blackS_ = clearS_ = whiteS_ = 0;
  error_ = smooth_ = 0;
  arrived_ = false;
  enter(Status::EnRoute);
}

void Robot::stop() {
  queued_ = 0;
  direction_ = 'S';
  if (status_ == Status::Manual) return;
  message_ = "Stopped. Pick a station to carry on.";
  enter(Status::Idle);
}

void Robot::setManual(bool on) {
  if (on == (status_ == Status::Manual)) return;
  queued_ = 0;
  direction_ = 'S';
  if (on) {
    known_ = false;  // it may be driven off the track
    message_ = "Hold a button to drive.";
    enter(Status::Manual);
  } else {
    message_ = "Put the robot just past a station line and set where it is.";
    enter(Status::Idle);
  }
}

void Robot::drive(char direction) {
  direction_ = direction;
  driveMs_ = in_.ms;
}

bool Robot::setPosition(int station) {
  if (status_ != Status::Idle || station < 0 || station >= STATION_COUNT) return false;
  last_ = station;
  known_ = true;
  message_ = "Position set. Pick a station.";
  return true;
}

bool Robot::setTuning(const Tuning& t) {
  if (status_ != Status::Idle) {
    message_ = "Stop the robot before you change the tuning.";
    return false;
  }
  // Written this way round so that NaN is refused too.
  if (!(t.cruise >= 15 && t.cruise <= 50 && t.kp >= 0 && t.kp <= 40 && t.kd >= 0 && t.kd <= 3)) return false;
  tuning_ = t;
  return true;
}

void Robot::positionLost(const char* why) {
  known_ = false;
  message_ = why;
}

// ---------------------------------------------------------------- Control loop

void Robot::enter(Status s) {
  status_ = s;
  enteredMs_ = in_.ms;
  openS_ = 0;
}

void Robot::fault(const char* why) {
  queued_ = 0;
  positionLost(why);
  enter(Status::Idle);
}

void Robot::removeFirstStop() {
  for (int i = 1; i < queued_; i++) queue_[i - 1] = queue_[i];
  if (queued_) queued_--;
}

// Counts one station each time all five sensors go black, then waits for white.
bool Robot::stationPassed(float dt) {
  if (countBlack(in_) == 5) {
    blackS_ += dt;
    clearS_ = 0;
  } else {
    blackS_ = 0;
    clearS_ += dt;
    if (clearS_ * 1000 >= STATION_REARM_MS) armed_ = true;
  }
  if (!armed_ || blackS_ * 1000 < STATION_DEBOUNCE_MS) return false;
  armed_ = false;
  last_ = (last_ + 1) % STATION_COUNT;
  return true;
}

// Weighted steering: the average position of the black sensors, -2 (left) to +2 (right).
void Robot::followLine(float dt, float& left, float& right) {
  const int n = countBlack(in_);
  if (n >= 1 && n <= 3) {
    float sum = 0;
    for (int i = 0; i < 5; i++)
      if (in_.black[i]) sum += i - 2;
    error_ = sum / n;
  } else if (n == 0) {
    // Lost the tape: keep turning towards the side where it was last seen.
    if (smooth_ > 0.5f) error_ = 2.6f;
    if (smooth_ < -0.5f) error_ = -2.6f;
  }
  // Four or five black is a cross-line, so the last heading is kept.

  const float before = smooth_;
  smooth_ += (error_ - smooth_) * dt / (STEER_SMOOTH_S + dt);
  const float turn = tuning_.kp * smooth_ + tuning_.kd * (smooth_ - before) / dt;
  left = tuning_.cruise + turn;
  right = tuning_.cruise - turn;
}

Outputs Robot::update(const Inputs& in) {
  float dt = started_ ? (in.ms - in_.ms) / 1000.0f : 0.005f;
  dt = clampf(dt, 0.001f, 0.05f);
  started_ = true;
  in_ = in;

  const bool nothingNear = in.distanceCm < 0;
  float left = 0, right = 0, servo = SERVO_CLOSED;
  bool halt = true;  // stop at once instead of ramping down

  // Keep counting while stopped for an obstacle: the robot can roll onto a line as it brakes.
  if (status_ == Status::EnRoute || status_ == Status::Obstacle) {
    if (stationPassed(dt) && last_ == target()) arrived_ = true;
  }

  if (status_ == Status::EnRoute) {
    whiteS_ = countBlack(in) == 0 ? whiteS_ + dt : 0;
    if (arrived_) {
      arrived_ = false;
      if (target() == 0) {
        queued_ = 0;
        message_ = "Back at Home.";
        enter(Status::Idle);
      } else {
        message_ = "Unloading.";
        enter(Status::Unloading);
      }
    } else if (blackS_ * 1000 > ALL_BLACK_FAULT_MS) {
      fault("All five sensors stay black. Was the robot lifted? Set where it is.");
    } else if (whiteS_ * 1000 > LINE_LOST_MS) {
      fault("Lost the line. Put the robot back and set where it is.");
    } else if (!in.sonarOk) {
      message_ = "The ultrasonic sensor is not answering. Check its wires.";
      enter(Status::Obstacle);
    } else if (!nothingNear && in.distanceCm < STOP_CM) {
      message_ = "Something is in the way.";
      enter(Status::Obstacle);
    } else {
      followLine(dt, left, right);
      halt = false;
    }
  } else if (status_ == Status::Obstacle) {
    const bool clear = in.sonarOk && (nothingNear || in.distanceCm > RESUME_CM);
    openS_ = clear ? openS_ + dt : 0;
    if (openS_ * 1000 >= RESUME_MS || arrived_) {
      message_ = "Following the line.";
      blackS_ = whiteS_ = 0;  // time spent waiting is not a fault
      enter(Status::EnRoute);
    }
  } else if (status_ == Status::Unloading) {
    const uint32_t t = in.ms - enteredMs_;
    if (t >= HATCH_WAIT_MS && t < HATCH_WAIT_MS + HATCH_OPEN_MS)
      servo = (HATCH_MODE == HATCH_DOUBLE && target() == 2) ? SERVO_REAR_OPEN : SERVO_FRONT_OPEN;
    if (t >= HATCH_WAIT_MS + HATCH_OPEN_MS + HATCH_CLOSE_MS) {
      removeFirstStop();
      depart();
    }
  } else if (status_ == Status::Manual) {
    if (in.ms - driveMs_ > MANUAL_TIMEOUT_MS) direction_ = 'S';
    const bool blocked = !in.sonarOk || (!nothingNear && in.distanceCm < MANUAL_STOP_CM);
    message_ = "Hold a button to drive.";
    halt = false;
    switch (direction_) {
      case 'F':
        if (blocked) {
          message_ = in.sonarOk ? "Something is in the way." : "The ultrasonic sensor is not answering.";
          halt = true;
        } else {
          left = right = DUTY_MANUAL;
        }
        break;
      case 'B': left = right = -DUTY_MANUAL; break;
      case 'L': left = -DUTY_MANUAL_TURN; right = DUTY_MANUAL_TURN; break;
      case 'R': left = DUTY_MANUAL_TURN; right = -DUTY_MANUAL_TURN; break;
      default: halt = true;
    }
  }

  if (halt) {
    out_.left = out_.right = 0;
  } else {
    out_.left = approach(out_.left, clampf(left, -DUTY_CAP, DUTY_CAP), DUTY_RAMP * dt);
    out_.right = approach(out_.right, clampf(right, -DUTY_CAP, DUTY_CAP), DUTY_RAMP * dt);
  }
  out_.servo = approach(out_.servo, servo, SERVO_SPEED * dt);
  return out_;
}
