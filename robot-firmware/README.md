# Delivery robot firmware (Group 15, Project C2)

ESP32-S3 code using the pins in the project plan. No extra libraries are needed.

## 1. Upload

1. In the Arduino IDE, open **Boards Manager** and install **esp32 by Espressif Systems**. This code was compiled with version 4.0.0.
2. Open `DeliveryRobot/DeliveryRobot.ino`. Keep all the files in that folder together.
3. Choose **Tools > Board > esp32 > ESP32S3 Dev Module**. Leave **USB CDC On Boot** on **Disabled**.
4. Plug a data cable into the USB-C port marked **UART** or **COM**, choose its port, and press **Upload**.
   If it will not connect, hold **BOOT**, tap **RESET**, release **BOOT** and try again.

**Never power the ESP32-S3 from USB and the 5 V rail together.** While USB is plugged in, pull the
jumper from the 5 V rail to the board's 5V pin. Keep the GND jumper in. Put the 5 V jumper back when you unplug USB.

## 2. Test each part

Lift the wheels off the table. With USB in and the 5 V jumper out, switch on the battery.
Open the **Serial Monitor** at **115200** and send one letter at a time.

| Send | What should happen | If not |
|---|---|---|
| `1` | Left wheels turn forward | Backwards: set `LEFT_REVERSED` to `true` in `Config.h`. Only one wheel wrong: swap its two leads |
| `2` | Left wheels turn back | |
| `3` | Right wheels turn forward | Same, with `RIGHT_REVERSED`. If the left wheels turn, channels A and B are swapped |
| `4` | Right wheels turn back | |
| `p` | Prints the sensors. Tape reads `BLACK`, board reads `white`, IR 1 is far left | All swapped: set `IR_BLACK_IS_HIGH` to `false`. One wrong: turn its blue trimmer |
| `p` | Distance follows your hand | `not answering`: check 5 V, GND, Trig, and Echo through the divider |
| `5` | Hatch opens, then closes | See below |
| `x` | Stops everything | |

The servo rests at 90 degrees when the robot is on. Fit the horn then, with the hatch closed.

## 3. Drive

1. Set the robot on the tape with its sensors **just past the Home line**, facing the driving direction:
   Home, then Station A, then Station B.
2. Switch on. Join the Wi-Fi **Group15-Robot** (password `deliver15`). If the phone warns that there is no internet, stay connected.
3. Open **http://192.168.4.1** and press Station A, Station B, or both in order. The robot returns Home by itself.

After Manual mode, a lifted robot or a lost line, the robot no longer knows where it is. Put it just past
any station line and press that station's name on the dashboard. Press STOP before you pick the robot up:
in the air all five sensors read black, the same as a station.

## 4. Tune on your track

Open **Tuning** on the dashboard. Change one slider at a time, then save. The robot remembers it.

- It hums or stalls: raise **Speed**.
- It leaves the line on bends: raise **Steering**, or lower **Speed**.
- It swings from side to side: lower **Steering**, or raise **Damping** a little.

## 5. Track and sensors

- Space the five IR sensors about 1.6 cm apart, 13 cm ahead of the middle of the robot, a few millimetres above the board.
- Make each station line at least 10 cm long, square to the track, and on a straight part.
- **Test the obstacle stop on a straight.** The ultrasonic sensor looks straight ahead, so on a tight bend it
  points off the track and can miss a box. Wider bends help.

## One hatch or two

The code opens one hatch, as in the plan. For the two-compartment tray in the 3D demo, change one line in `Config.h`:

```
#define HATCH_MODE HATCH_DOUBLE
```

Station A then opens the front hatch (0 degrees) and Station B the rear one (180 degrees).

## Files

| File | What it does |
|---|---|
| `Config.h` | Every setting: pins, speeds, distances, Wi-Fi name, hatch |
| `RobotLogic` | Line following, station counting, obstacle stop, queue |
| `Hardware` | Reads the sensors, drives the motors and servo, holds the 70% motor cap |
| `Dashboard`, `WebPage.h` | Wi-Fi, web server and the page |
| `BenchTest` | The Serial Monitor tests |
| `test/` | Runs the robot's logic on a simulated track: `sh test/run.sh` (needs g++) |
