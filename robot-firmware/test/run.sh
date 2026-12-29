#!/bin/sh
# Tests the robot's logic on a computer: sh run.sh
cd "$(dirname "$0")" || exit 1
fail=0
for mode in 1 2; do
  g++ -std=c++17 -O2 -Wall -Wextra -Wno-format-zero-length -DHATCH_MODE=$mode sim.cpp ../DeliveryRobot/RobotLogic.cpp -o /tmp/robot-sim$mode || exit 1
  echo "== hatch mode $mode"; /tmp/robot-sim$mode || fail=1
done
exit $fail
