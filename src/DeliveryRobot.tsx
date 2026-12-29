/**
 * COE 381 Project C2: Autonomous Delivery Robot (Group 15)
 * Interactive 3D build guide and live working demo.
 * React + TypeScript + Tailwind CSS + Three.js, in one file.
 *
 *   1. Project data    pins, rails, parts, build steps, wiring
 *   2. Track           centreline geometry and the "is the floor black here?" test
 *   3. Firmware sim    line following, sonar, station counter, servo, storyboard
 *   4. 3D engine       part models, wires, track, cameras, picking, recording
 *   5. React UI        dashboard, build guide, inspector, demo controls
 *
 * World units are centimetres. Robot frame: +x forward, +y up, +z to the robot's right.
 */
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const { useEffect, useMemo, useRef, useState } = React;

/* ================================================================== */
/* 1. Project data                                                     */
/* ================================================================== */

type Vec = [number, number, number];
type Rail = 'vm' | 'v5' | 'v33' | 'gnd' | 'sig';
type Mode = 'build' | 'demo' | 'manual';

const RAILS: Record<Rail, { name: string; color: string; hex: number }> = {
  vm: { name: '7.4 V motor', color: '#ff6a2b', hex: 0xff5a1f },
  v5: { name: '5.0 V', color: '#f0322f', hex: 0xe0221f },
  v33: { name: '3.3 V logic', color: '#ffc02e', hex: 0xffb514 },
  gnd: { name: 'Common GND', color: '#6b7075', hex: 0x24272a },
  sig: { name: 'Signal', color: '#22c7b8', hex: 0x12bfae },
};

interface PartInfo {
  name: string;
  step: number;
  rail: string;
  role: string;
  pins: [string, string][];
  note?: string;
}

const PARTS: Record<string, PartInfo> = {
  deck1: {
    name: '4WD chassis, lower deck', step: 1, rail: 'No power',
    role: 'Carries the four motors underneath and the battery, charger and buck converter on top.',
    pins: [], note: 'Peel the film off the acrylic before you bolt anything to it.',
  },
  motors: {
    name: 'DC gear motors and wheels (4)', step: 1, rail: '7.4 V motor rail, PWM capped at 70%',
    role: 'The two left motors share driver channel A. The two right motors share channel B, so the robot steers by running the sides at different speeds.',
    pins: [['Left pair', 'AO1 and AO2'], ['Right pair', 'BO1 and BO2']],
    note: '70% of a full 8.4 V pack is about 5.9 V average. If one wheel spins backwards, swap its two leads.',
  },
  battery: {
    name: 'Dual 18650 battery holder', step: 2, rail: '7.4 V nominal, 8.4 V full',
    role: 'Two protected Li-ion cells in series. This is the only energy source on the robot.',
    pins: [['Red lead', 'Charger B+'], ['Black lead', 'Charger B−']],
    note: 'Leave the cells out until every wire has been checked with a multimeter.',
  },
  charger: {
    name: '2S Type-C charger module', step: 2, rail: '7.4 V pack side',
    role: 'Recharges the two-cell pack over USB-C and passes battery power on to the rest of the robot.',
    pins: [['P+', 'TB6612FNG VM, LM2596 IN+, MB102 input'], ['P−', 'Common GND']],
    note: 'Set the board to 2S (8.4 V), not 3S (12.6 V), before you connect the cells. Never charge unattended.',
  },
  buck: {
    name: 'LM2596 buck converter', step: 3, rail: '7.4 V in, 5.0 V out',
    role: 'Steps the battery down to the 5.0 V rail for the ESP32-S3, HC-SR04 and SG90.',
    pins: [['IN+ / IN−', 'Charger P+ / P−'], ['OUT+ / OUT−', '5.0 V rail / GND rail']],
    note: 'Turn the brass trimmer until the output reads 5.0 V before you connect the ESP32-S3.',
  },
  mb102psu: {
    name: 'MB102 power module', step: 3, rail: '7.4 V in, 3.3 V out',
    role: 'Feeds the 3.3 V rail for the IR array, so every sensor output stays safe for the ESP32-S3.',
    pins: [['Inner jumper', '3.3 V'], ['Outer jumper', 'OFF, that rail is fed by the LM2596']],
    note: 'Never set both this module and the LM2596 to drive the same rail.',
  },
  deck2: {
    name: '4WD chassis, upper deck', step: 4, rail: 'No power',
    role: 'Sits on brass standoffs above the power parts. It holds the breadboard on the left and the delivery tray on the right.',
    pins: [], note: 'Pull the power leads up through the slots before you tighten the standoffs.',
  },
  breadboard: {
    name: 'MB102 breadboard, 830 points', step: 4, rail: '5.0 V outer rail, 3.3 V inner rail',
    role: 'Holds the ESP32-S3, motor driver, power module and voltage divider without soldering.',
    pins: [['Outer rail', '5.0 V and GND'], ['Inner rail', '3.3 V and GND']],
    note: 'Join the two GND rails with a jumper. Without a common ground the signals will not read correctly.',
  },
  esp32: {
    name: 'ESP32-S3 Dev Module', step: 4, rail: '5.0 V in, 3.3 V logic',
    role: 'Reads the sensors, steers the motors, moves the servo and hosts the Wi-Fi dashboard.',
    pins: [
      ['IR 1 to 5', 'GPIO4, 5, 6, 7, 8'], ['Trig / Echo', 'GPIO9 / GPIO10'], ['Servo', 'GPIO16'],
      ['PWMA, AIN1, AIN2', 'GPIO11, 12, 13'], ['PWMB, BIN1, BIN2', 'GPIO17, 14, 21'], ['STBY', 'GPIO18'],
    ],
    note: 'Keep GPIO0, 3, 45 and 46 (boot), 19 and 20 (USB), 35 to 37, 43, 44 and 48 free.',
  },
  driver: {
    name: 'TB6612FNG motor driver', step: 5, rail: 'VM 7.4 V, VCC 3.3 V',
    role: 'Turns the ESP32-S3 PWM and direction signals into motor current for the left and right pairs.',
    pins: [
      ['PWMA', 'GPIO11'], ['AIN1 / AIN2', 'GPIO12 / GPIO13'], ['PWMB', 'GPIO17'],
      ['BIN1 / BIN2', 'GPIO14 / GPIO21'], ['STBY', 'GPIO18'],
    ],
    note: 'STBY must be HIGH or the motors stay off. The chip is rated 1.2 A continuous per channel, so do not hold the wheels stalled.',
  },
  ir: {
    name: 'TCRT5000 line sensors (5)', step: 6, rail: '3.3 V logic rail',
    role: 'Look down at the floor and tell black tape from white board. All five black at once means a station.',
    pins: [['IR 1, far left', 'GPIO4'], ['IR 2', 'GPIO5'], ['IR 3, centre', 'GPIO6'], ['IR 4', 'GPIO7'], ['IR 5, far right', 'GPIO8']],
    note: 'Use the DO pins. Set each blue trimmer until its LED flips cleanly between tape and board.',
  },
  sonar: {
    name: 'HC-SR04 ultrasonic sensor', step: 6, rail: '5.0 V rail',
    role: 'Measures the distance to whatever is ahead, so the robot can stop before it hits it.',
    pins: [['Trig', 'GPIO9'], ['Echo', 'Divider, then GPIO10']],
    note: 'Echo is a 5 V output. Never connect it straight to the ESP32-S3.',
  },
  divider: {
    name: '1 kΩ / 2 kΩ voltage divider', step: 6, rail: '5 V in, 3.33 V out',
    role: 'Lowers the Echo signal to a safe level: 5 V × 2 ÷ (1 + 2) = 3.33 V.',
    pins: [['Echo to 1 kΩ', 'Input, 5 V'], ['1 kΩ meets 2 kΩ', 'GPIO10, 3.33 V'], ['Other end of 2 kΩ', 'GND']],
    note: 'Measure the middle point before you connect GPIO10. If the resistors are swapped it reads 1.67 V.',
  },
  servo: {
    name: 'SG90 micro servo', step: 7, rail: '5.0 V rail',
    role: 'Rests at 90°. Turning to 0° opens the front hatch and turning to 180° opens the rear hatch.',
    pins: [['Signal (orange)', 'GPIO16'], ['V+ (red)', '5.0 V rail'], ['GND (brown)', 'GND rail']],
    note: 'Set the servo to 90° in code before you screw the horn on.',
  },
  tray: {
    name: 'Delivery tray and hatches', step: 7, rail: 'No power',
    role: 'Two compartments with a sloped floor. When a hatch drops it becomes a ramp and the parcel slides out to the right.',
    pins: [], note: 'A slope of about 20° lets a small cardboard box slide on its own.',
  },
};

const STEPS: { title: string; short: string; text: string; check: string }[] = [
  { short: 'Chassis', title: '4WD chassis and DC gear motors', text: 'Bolt the four gear motors under the lower deck with the shafts facing out, then push on the wheels.', check: 'All four wheels turn freely and touch the table.' },
  { short: 'Battery', title: 'Battery holder and Type-C charger', text: 'Fix the 18650 holder at the back of the lower deck and the charger just in front of it.', check: 'The charger is set to 2S. The cells are still out.' },
  { short: 'Regulators', title: 'LM2596 (5.0 V) and MB102 module (3.3 V)', text: 'Mount the buck converter at the front of the lower deck. Set the MB102 inner jumper to 3.3 V and the outer jumper to OFF. The module plugs into the breadboard in the next step.', check: 'The multimeter reads 5.0 V and 3.3 V with nothing else connected.' },
  { short: 'Controller', title: 'Breadboard and ESP32-S3', text: 'Fit the upper deck on its standoffs, stick the breadboard on the left side and press in the ESP32-S3 with its USB-C ports facing the back.', check: 'The ESP32-S3 starts from the 5.0 V rail and uploads a test sketch.' },
  { short: 'Driver', title: 'TB6612FNG driver and motor wiring', text: 'Plug the driver in next to the ESP32-S3. Join the left motors to channel A and the right motors to channel B, then wire VM straight from the battery.', check: 'With the wheels off the table, each side runs both ways at 70% duty or less.' },
  { short: 'Sensors', title: 'IR array, HC-SR04 and divider', text: 'Hang the five IR sensors under the front edge facing the floor. Bolt the HC-SR04 to the bumper and build the 1 kΩ / 2 kΩ divider on the breadboard.', check: 'The divider output reads about 3.3 V, and each IR LED flips over the tape.' },
  { short: 'Hatch', title: 'SG90 servo and delivery hatch', text: 'Fix the two-compartment tray on the right side, mount the servo above the hatches and link the horn to both.', check: '0° opens the front hatch, 90° closes both and 180° opens the rear hatch.' },
];

/** Every jumper wire: [rail, from "part.anchor", to "part.anchor", optional points to pass through]. */
type WireDef = [Rail, string, string, string[]?];
const WIRES: WireDef[] = [
  // 7.4 V: battery, charger, then the three things that run from the raw pack
  ['vm', 'battery.pos', 'charger.bp'],
  ['vm', 'charger.pp', 'buck.inp'],
  ['vm', 'charger.pp', 'driver.VM', ['deck2.slotM']],
  ['vm', 'charger.pp', 'mb102psu.inp', ['deck2.slotF', 'deck2.frontA']],
  // switched motor outputs
  ['vm', 'driver.AO1', 'motorFL.a', ['deck2.leftF']],
  ['vm', 'driver.AO2', 'motorFL.b', ['deck2.leftF2']],
  ['vm', 'driver.AO1', 'motorRL.a', ['deck2.leftR']],
  ['vm', 'driver.AO2', 'motorRL.b', ['deck2.leftR2']],
  ['vm', 'driver.BO1', 'motorFR.a', ['deck2.slotM']],
  ['vm', 'driver.BO2', 'motorFR.b', ['deck2.slotM2']],
  ['vm', 'driver.BO1', 'motorRR.a', ['deck2.slotM']],
  ['vm', 'driver.BO2', 'motorRR.b', ['deck2.slotM2']],
  // 5.0 V
  ['v5', 'buck.outp', 'breadboard.v5a', ['deck2.leftF2']],
  ['v5', 'breadboard.v5b', 'esp32.5V'],
  ['v5', 'breadboard.v5c', 'sonar.vcc', ['deck2.frontB']],
  ['v5', 'breadboard.v5d', 'servo.vp', ['deck2.overB']],
  // 3.3 V
  ['v33', 'breadboard.v33a', 'driver.VCC'],
  ['v33', 'breadboard.v33b', 'ir.vcc', ['deck2.slotF']],
  // ground
  ['gnd', 'battery.neg', 'charger.bn'],
  ['gnd', 'charger.pn', 'buck.inn'],
  ['gnd', 'charger.pn', 'mb102psu.inn', ['deck2.slotF2', 'deck2.frontA2']],
  ['gnd', 'buck.outn', 'breadboard.g5a', ['deck2.leftF']],
  ['gnd', 'breadboard.g5b', 'esp32.GND'],
  ['gnd', 'breadboard.g5c', 'breadboard.g33c'],
  ['gnd', 'breadboard.g33a', 'driver.GND'],
  ['gnd', 'breadboard.g5d', 'sonar.gnd', ['deck2.frontB2']],
  ['gnd', 'breadboard.g33b', 'ir.gnd', ['deck2.slotF2']],
  ['gnd', 'breadboard.g33d', 'servo.gnd', ['deck2.overA']],
  ['gnd', 'divider.gnd', 'breadboard.g5e'],
  // signals
  ['sig', 'ir.do1', 'esp32.4', ['deck2.leftF']],
  ['sig', 'ir.do2', 'esp32.5', ['deck2.leftF']],
  ['sig', 'ir.do3', 'esp32.6', ['deck2.leftF2']],
  ['sig', 'ir.do4', 'esp32.7', ['deck2.leftF2']],
  ['sig', 'ir.do5', 'esp32.8', ['deck2.leftF2']],
  ['sig', 'sonar.trig', 'esp32.9', ['deck2.frontB']],
  ['sig', 'sonar.echo', 'divider.in', ['deck2.frontB2']],
  ['sig', 'divider.mid', 'esp32.10'],
  ['sig', 'servo.sig', 'esp32.16', ['deck2.overA']],
  ['sig', 'driver.PWMA', 'esp32.11'],
  ['sig', 'driver.AIN1', 'esp32.12'],
  ['sig', 'driver.AIN2', 'esp32.13'],
  ['sig', 'driver.BIN1', 'esp32.14'],
  ['sig', 'driver.BIN2', 'esp32.21'],
  ['sig', 'driver.PWMB', 'esp32.17'],
  ['sig', 'driver.STBY', 'esp32.18'],
];

/* ================================================================== */
/* 2. Track: closed loop of 2 cm tape with three cross-line stations   */
/* ================================================================== */

const BOARD = { w: 250, d: 160 };
const TAPE = 2;

interface TrackPoint { x: number; z: number; tx: number; tz: number; s: number }

/** Corners with a fillet radius, in driving order. The robot's right side always faces out. */
const TRACK: TrackPoint[] = (() => {
  const corners: Vec[] = [
    [-95, 48, 26], [95, 48, 26], [95, -48, 26], [38, -48, 22],
    [8, -12, 22], [-30, -12, 22], [-55, -48, 22], [-95, -48, 26],
  ];
  const raw: { x: number; z: number }[] = [];
  const n = corners.length;
  const unit = (a: Vec, b: Vec) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return { x: (b[0] - a[0]) / l, z: (b[1] - a[1]) / l };
  };
  let prevEnd: { x: number; z: number } | null = null;
  let first: { x: number; z: number } | null = null;
  const line = (a: { x: number; z: number }, b: { x: number; z: number }) => {
    const l = Math.hypot(b.x - a.x, b.z - a.z), k = Math.max(1, Math.round(l));
    for (let i = 0; i < k; i++) raw.push({ x: a.x + ((b.x - a.x) * i) / k, z: a.z + ((b.z - a.z) * i) / k });
  };
  for (let i = 0; i < n; i++) {
    const c = corners[i], d1 = unit(corners[(i + n - 1) % n], c), d2 = unit(c, corners[(i + 1) % n]);
    const cross = d1.x * d2.z - d1.z * d2.x, turn = Math.atan2(cross, d1.x * d2.x + d1.z * d2.z);
    const r = c[2], t = r * Math.tan(Math.abs(turn) / 2), side = Math.sign(turn);
    const start = { x: c[0] - d1.x * t, z: c[1] - d1.z * t }, end = { x: c[0] + d2.x * t, z: c[1] + d2.z * t };
    if (prevEnd) line(prevEnd, start); else first = start;
    const cx = start.x - d1.z * r * side, cz = start.z + d1.x * r * side;
    const a0 = Math.atan2(start.z - cz, start.x - cx), k = Math.max(6, Math.round((Math.abs(turn) * r)));
    for (let j = 0; j < k; j++) {
      const a = a0 + (turn * j) / k;
      raw.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r });
    }
    prevEnd = end;
  }
  line(prevEnd!, first!);
  let s = 0;
  return raw.map((p, i) => {
    const q = raw[(i + 1) % raw.length], l = Math.hypot(q.x - p.x, q.z - p.z);
    const out = { ...p, tx: (q.x - p.x) / l, tz: (q.z - p.z) / l, s };
    s += l;
    return out;
  });
})();

function nearestTrack(x: number, z: number) {
  let best = 0, bd = Infinity;
  for (let i = 0; i < TRACK.length; i++) {
    const d = (TRACK[i].x - x) ** 2 + (TRACK[i].z - z) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  const p = TRACK[best];
  const along = (x - p.x) * p.tx + (z - p.z) * p.tz;
  const dist = Math.abs(along) < 1.2 ? Math.abs((x - p.x) * p.tz - (z - p.z) * p.tx) : Math.sqrt(bd);
  return { i: best, dist };
}

interface Station { name: string; x: number; z: number; i: number; tx: number; tz: number }
const STATIONS: Station[] = ([['Home', -50, 48], ['Station A', 95, -8], ['Station B', -95, 8]] as [string, number, number][])
  .map(([name, x, z]) => {
    const { i } = nearestTrack(x, z);
    return { name, x: TRACK[i].x, z: TRACK[i].z, i, tx: TRACK[i].tx, tz: TRACK[i].tz };
  });
const CROSS_LEN = 14;

/** What a TCRT5000 sees at a floor position. */
function isBlack(x: number, z: number) {
  for (const s of STATIONS) {
    const dx = x - s.x, dz = z - s.z;
    if (Math.abs(dx * s.tx + dz * s.tz) < TAPE / 2 && Math.abs(-dx * s.tz + dz * s.tx) < CROSS_LEN / 2) return true;
  }
  return nearestTrack(x, z).dist < TAPE / 2;
}

/* ================================================================== */
/* 3. Firmware simulation                                              */
/* ================================================================== */

type Status = 'IDLE' | 'EN ROUTE' | 'OBSTACLE DETECTED' | 'UNLOADING' | 'MANUAL';
type Cmd = 'F' | 'B' | 'L' | 'R' | 'S';

const CFG = {
  dt: 1 / 120,
  pwmCap: 70,          // % duty: keeps the motors near 6 V average on a full pack
  cruise: 31,          // % duty on a straight
  kp: 11, kd: 1.1,     // steering gains, in % duty per sensor position
  speed: 0.9,          // cm/s per % duty
  grip: 17,            // effective track width while skid steering, cm
  irX: 13, irPitch: 1.6,
  sonarX: 14.2, sonarHalfAngle: Math.PI / 12, sonarMax: 200,
  stopAt: 18, resumeAt: 25,
  debounce: 0.03,      // all five must stay black this long to count
};

interface Parcel { k: number; station: number; loaded: boolean }
interface Sim {
  t: number; x: number; z: number; th: number;
  dl: number; dr: number; vl: number; vr: number; wl: number; wr: number;
  ir: boolean[]; err: number; lastErr: number; dist: number | null; tick: number;
  status: Status; manual: boolean; cmd: Cmd; blocked: boolean;
  count: number; armed: boolean; blackFor: number; clearFor: number; openFor: number;
  queue: number[]; picked: number[]; target: number | null; phase: number; slot: number;
  servo: number; servoGoal: number; parcels: Parcel[];
  obs: { x: number; z: number; nx: number; nz: number; p: number; goal: number };
  chapter: number; script: number; since: number; tap: string; scripted: boolean; done: boolean;
}

const fwd = (s: { th: number }) => ({ x: Math.cos(s.th), z: -Math.sin(s.th) });
const right = (s: { th: number }) => ({ x: Math.sin(s.th), z: Math.cos(s.th) });
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

function newSim(scripted: boolean): Sim {
  const h = STATIONS[0];
  const th = Math.atan2(-h.tz, h.tx);
  const back = CFG.irX - 2; // parked just past the Home line, as it stops after a lap
  const s: Sim = {
    t: 0, x: h.x - h.tx * back, z: h.z - h.tz * back, th,
    dl: 0, dr: 0, vl: 0, vr: 0, wl: 0, wr: 0,
    ir: [false, false, false, false, false], err: 0, lastErr: 0, dist: null, tick: 0,
    status: 'IDLE', manual: false, cmd: 'S', blocked: false,
    count: 0, armed: true, blackFor: 0, clearFor: 0, openFor: 0,
    queue: [], picked: [], target: null, phase: 0, slot: 0,
    servo: 90, servoGoal: 90, parcels: [],
    obs: { x: 60, z: 48, nx: 0, nz: -1, p: 0, goal: 0 },
    chapter: 0, script: 0, since: 0, tap: '', scripted, done: false,
  };
  sense(s);
  return s;
}

function sense(s: Sim) {
  const f = fwd(s), r = right(s);
  for (let i = 0; i < 5; i++) {
    const o = (i - 2) * CFG.irPitch;
    s.ir[i] = isBlack(s.x + f.x * CFG.irX + r.x * o, s.z + f.z * CFG.irX + r.z * o);
  }
}

const OBS_HALF = 5;
const obstaclePos = (s: Sim) => {
  const e = 1 - (1 - s.obs.p) ** 3, off = (1 - e) * 34;
  return { x: s.obs.x + s.obs.nx * off, z: s.obs.z + s.obs.nz * off };
};

/** Nearest echo inside the 30 degree cone, or null when nothing answers. */
function ping(s: Sim): number | null {
  if (s.obs.p < 0.02) return null;
  const f = fwd(s), ox = s.x + f.x * CFG.sonarX, oz = s.z + f.z * CFG.sonarX, c = obstaclePos(s);
  // box axes follow the tape direction at the obstacle
  const ax = -s.obs.nz, az = s.obs.nx;
  let best = Infinity;
  for (let i = -6; i <= 6; i++) {
    const a = s.th + (i / 6) * CFG.sonarHalfAngle, dx = Math.cos(a), dz = -Math.sin(a);
    let t0 = 0, t1 = CFG.sonarMax;
    for (const [ux, uz] of [[ax, az], [s.obs.nx, s.obs.nz]]) {
      const o = (ox - c.x) * ux + (oz - c.z) * uz, d = dx * ux + dz * uz;
      if (Math.abs(d) < 1e-6) { if (Math.abs(o) > OBS_HALF) t1 = -1; continue; }
      const a1 = (-OBS_HALF - o) / d, a2 = (OBS_HALF - o) / d;
      t0 = Math.max(t0, Math.min(a1, a2)); t1 = Math.min(t1, Math.max(a1, a2));
    }
    if (t0 <= t1) best = Math.min(best, t0);
  }
  return best === Infinity ? null : best;
}

function send(s: Sim, stops: number[]) {
  if (s.status !== 'IDLE' || s.manual || !stops.length) return;
  s.queue = stops.slice(0, 2);
  s.parcels = s.queue.map((station) => ({ k: 0, station, loaded: true }));
  s.slot = 0;
  s.target = s.queue.shift()!;
  s.status = 'EN ROUTE';
  s.picked = [];
  s.phase = 0;
  s.lastErr = 0;
}

function placeObstacle(s: Sim, ahead = 46) {
  const f = fwd(s);
  const { i } = nearestTrack(s.x + f.x * CFG.irX, s.z + f.z * CFG.irX);
  let j = i, d = 0;
  while (d < ahead) { d += 1; j = (j + 1) % TRACK.length; }
  const p = TRACK[j];
  s.obs = { x: p.x, z: p.z, nx: p.tz, nz: -p.tx, p: 0, goal: 1 };
}

/** One pass of the control loop. */
function step(s: Sim) {
  const dt = CFG.dt;
  s.t += dt; s.since += dt; s.tick++;
  if (s.scripted) runScript(s);

  sense(s);
  if (s.tick % 6 === 0) s.dist = ping(s);
  s.obs.p = clamp(s.obs.p + Math.sign(s.obs.goal - s.obs.p) * dt * 1.6, 0, 1);

  // Station counter: five blacks held for the debounce time count once, then re-arm on white
  const all = s.ir.every(Boolean);
  s.blackFor = all ? s.blackFor + dt : 0;
  s.clearFor = all ? 0 : s.clearFor + dt;
  if (!s.armed && s.clearFor > 0.25) s.armed = true;
  let arrived = false;
  if (s.armed && s.blackFor >= CFG.debounce && !s.manual) {
    s.armed = false;
    s.count++;
    arrived = s.status === 'EN ROUTE' && s.count % 3 === s.target;
  }

  let L = 0, R = 0;
  s.blocked = false;
  if (s.manual) {
    s.status = 'MANUAL';
    const near = s.dist !== null && s.dist < 8;
    if (s.cmd === 'F') { if (near) s.blocked = true; else L = R = 50; }
    if (s.cmd === 'B') L = R = -42;
    if (s.cmd === 'L') { L = -38; R = 38; }
    if (s.cmd === 'R') { L = 38; R = -38; }
  } else if (s.status === 'EN ROUTE') {
    if (arrived) {
      s.phase = 0;
      s.status = s.target === 0 ? 'IDLE' : 'UNLOADING';
      if (s.target === 0) { s.target = null; s.parcels = []; }
    } else if (s.dist !== null && s.dist < CFG.stopAt) {
      s.status = 'OBSTACLE DETECTED';
      s.openFor = 0;
    } else {
      // weighted differential steering
      const on = s.ir.map((b, i) => (b ? i - 2 : null)).filter((v): v is number => v !== null);
      if (on.length) s.err = on.reduce((a, b) => a + b, 0) / on.length;
      else s.err = Math.sign(s.lastErr) * 2.6;
      const smooth = s.lastErr + (s.err - s.lastErr) * 0.09;
      const turn = CFG.kp * smooth + CFG.kd * ((smooth - s.lastErr) / dt) * 0.12;
      s.lastErr = smooth;
      L = CFG.cruise + turn; R = CFG.cruise - turn;
    }
  } else if (s.status === 'OBSTACLE DETECTED') {
    s.openFor = s.dist === null || s.dist > CFG.resumeAt ? s.openFor + dt : 0;
    if (s.openFor > 0.7) s.status = 'EN ROUTE';
  } else if (s.status === 'UNLOADING') {
    s.phase += dt;
    const open = s.target === 1 ? 0 : 180; // Station A uses the front hatch, Station B the rear
    s.servoGoal = s.phase > 0.7 && s.phase < 3.5 ? open : 90;
    const p = s.parcels.find((q) => q.station === s.target);
    if (p && s.phase > 1.25) { p.loaded = false; p.k = Math.min(1, p.k + dt / 1.15); }
    if (s.phase > 4.4) {
      s.slot++;
      s.target = s.queue.length ? s.queue.shift()! : 0;
      s.status = 'EN ROUTE';
      s.lastErr = 0;
    }
  }

  // TB6612FNG stage: cap the duty, then let the motors follow with a short lag
  s.dl = clamp(L, -CFG.pwmCap, CFG.pwmCap);
  s.dr = clamp(R, -CFG.pwmCap, CFG.pwmCap);
  const lag = 1 - Math.exp(-dt / 0.07);
  s.vl += (s.dl * CFG.speed - s.vl) * lag;
  s.vr += (s.dr * CFG.speed - s.vr) * lag;
  const v = (s.vl + s.vr) / 2;
  s.th += ((s.vr - s.vl) / CFG.grip) * dt;
  s.x = clamp(s.x + Math.cos(s.th) * v * dt, -150, 150);
  s.z = clamp(s.z - Math.sin(s.th) * v * dt, -104, 104);
  s.wl += (s.vl * dt) / 3.25; s.wr += (s.vr * dt) / 3.25;
  s.servo += clamp(s.servoGoal - s.servo, -190 * dt, 190 * dt);
}

/** 0 closed, 1 fully open. Servo 0 degrees opens the front hatch, 180 the rear one. */
const hatchOpen = (s: Sim, i: number) => clamp((i === 0 ? 90 - s.servo : s.servo - 90) / 90, 0, 1);

/* ---- Storyboard ---------------------------------------------------- */

const CHAPTERS = [
  { short: 'Dispatch', caption: 'An operator queues Station A, then Station B, from the web app.' },
  { short: 'Line following', caption: 'Five IR sensors follow the 2 cm tape and steer the left and right motors.' },
  { short: 'Obstacle', caption: 'The HC-SR04 sees a box ahead. The robot stops and waits until the way is clear.' },
  { short: 'Station A', caption: 'All five sensors read black at the cross-line. The servo drops the front hatch.' },
  { short: 'Station B', caption: 'The second stop in the queue. The same servo turns the other way for the rear hatch.' },
  { short: 'Return', caption: 'With the queue empty, the robot follows the line back to Home.' },
  { short: 'Manual drive', caption: 'The operator switches to Manual and drives off the track from the browser.' },
];

const press = (t: number, c: Cmd) => ({ when: (s: Sim) => s.since > t, run: (s: Sim) => { s.cmd = c; } });
const SCRIPT: { when: (s: Sim) => boolean; run: (s: Sim) => void }[] = [
  { when: (s) => s.since > 1.4, run: (s) => { s.tap = 'pick1'; s.picked = [1]; } },
  { when: (s) => s.since > 0.9, run: (s) => { s.tap = 'pick2'; s.picked = [1, 2]; } },
  { when: (s) => s.since > 1.0, run: (s) => { s.tap = 'send'; } },
  { when: (s) => s.since > 0.5, run: (s) => { s.tap = ''; send(s, [1, 2]); } },
  { when: (s) => s.since > 0.5, run: (s) => { s.chapter = 1; } },
  { when: (s) => s.x > 2, run: (s) => { s.chapter = 2; s.obs = { x: 60, z: 48, nx: 0, nz: -1, p: 0, goal: 1 }; } },
  { when: (s) => s.status === 'OBSTACLE DETECTED' && s.since > 3.6, run: (s) => { s.obs.goal = 0; } },
  { when: (s) => s.status === 'EN ROUTE' && s.since > 1.8, run: (s) => { s.chapter = 1; } },
  { when: (s) => s.x > 85 && s.z < 40, run: (s) => { s.chapter = 3; } },
  { when: (s) => s.status === 'EN ROUTE' && s.slot === 1 && s.since > 1, run: (s) => { s.chapter = 4; } },
  { when: (s) => s.status === 'EN ROUTE' && s.slot === 2 && s.since > 1, run: (s) => { s.chapter = 5; } },
  { when: (s) => s.status === 'IDLE' && s.since > 1, run: () => {} },
  { when: (s) => s.since > 1.2, run: (s) => { s.chapter = 6; s.tap = 'manual'; } },
  { when: (s) => s.since > 0.6, run: (s) => { s.tap = ''; s.manual = true; s.cmd = 'S'; } },
  press(0.7, 'F'), press(0.6, 'L'), press(0.36, 'F'), press(1.0, 'R'), press(0.62, 'F'), press(1.0, 'L'), press(0.5, 'B'), press(0.7, 'S'),
  { when: (s) => s.since > 1.4, run: (s) => { s.done = true; } },
];
function runScript(s: Sim) {
  const ev = SCRIPT[s.script];
  if (ev && ev.when(s)) { s.script++; s.since = 0; ev.run(s); }
}

/** The run is deterministic, so play it once up front: that gives a scrubbable timeline. */
const STORY = (() => {
  const s = newSim(true), keys: Sim[] = [], starts: { t: number; chapter: number }[] = [{ t: 0, chapter: 0 }];
  while (!s.done && s.t < 180) {
    if (s.tick % 60 === 0) keys.push(structuredClone(s));
    const c = s.chapter;
    step(s);
    if (s.chapter !== c) starts.push({ t: s.t, chapter: s.chapter });
  }
  return { keys, starts, length: s.t, complete: s.done };
})();
function storyAt(t: number): Sim {
  const k = clamp(Math.floor(t * 2), 0, STORY.keys.length - 1), s = structuredClone(STORY.keys[k]);
  while (s.t < t && !s.done) step(s);
  return s;
}

/* ================================================================== */
/* 4. 3D engine                                                        */
/* ================================================================== */

type Anchor = { p: THREE.Vector3; d: THREE.Vector3 };
interface Part {
  id: string; info: string; step: number; group: THREE.Group;
  home: THREE.Vector3; explode: THREE.Vector3; anchors: Record<string, Anchor>;
  inst: number; goal: number; delay: number;
  bench: number; // 1 while the part waits on the table for the part it plugs into
}

const M = (color: number, roughness = 0.6, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

const MAT = {
  black: M(0x17181a, 0.55), rubber: M(0x141415, 0.92), yellow: M(0xf4c20d, 0.45), steel: M(0xc9ccd0, 0.28, 0.9),
  dark: M(0x2a2c2f, 0.5), gold: M(0xd9a93a, 0.32, 0.85), brass: M(0xc69a45, 0.35, 0.8), white: M(0xf0efe9, 0.6),
  pcbBlue: M(0x17489c, 0.5), pcbRed: M(0xb3201e, 0.5), pcbBlack: M(0x1b1d20, 0.45), pcbGreen: M(0x1d6a4a, 0.5),
  shell: M(0xe9e8e3, 0.62), cardboard: M(0xc49363, 0.9), tape: M(0x0d0d0e, 0.95), tan: M(0xd8bd8c, 0.6),
  acrylic: new THREE.MeshPhysicalMaterial({ color: 0x9fb4bf, roughness: 0.12, transparent: true, opacity: 0.34, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false }),
  servo: new THREE.MeshPhysicalMaterial({ color: 0x1f5fd0, roughness: 0.2, transparent: true, opacity: 0.86, clearcoat: 0.6 }),
};

type Mat = THREE.Material | THREE.Material[];
function box(g: THREE.Object3D, w: number, h: number, d: number, m: Mat, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; g.add(o);
  return o;
}
function rbox(g: THREE.Object3D, w: number, h: number, d: number, r: number, m: Mat, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), m);
  o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; g.add(o);
  return o;
}
function cyl(g: THREE.Object3D, r: number, h: number, m: Mat, x = 0, y = 0, z = 0, axis: 'x' | 'y' | 'z' = 'y', r2 = r, seg = 28) {
  const o = new THREE.Mesh(new THREE.CylinderGeometry(r2, r, h, seg), m);
  if (axis === 'x') o.rotation.z = -Math.PI / 2;
  if (axis === 'z') o.rotation.x = Math.PI / 2;
  o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; g.add(o);
  return o;
}

/** Draws text or patterns to a texture, so nothing has to be downloaded. */
function paint(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
/** A flat printed label lying on top of something. Text reads with +x to the right unless turned. */
function label(g: THREE.Object3D, text: string, w: number, d: number, color: string, x: number, y: number, z: number, turn = 0, bg = '') {
  const k = 72;
  const tex = paint(Math.max(32, Math.round(w * k)), Math.max(16, Math.round(d * k)), (c) => {
    if (bg) { c.fillStyle = bg; c.fillRect(0, 0, c.canvas.width, c.canvas.height); }
    c.fillStyle = color; c.textAlign = 'center'; c.textBaseline = 'middle';
    const lines = text.split('\n');
    let size = c.canvas.height / lines.length * 0.86;
    c.font = `600 ${size}px Arial, sans-serif`;
    const widest = Math.max(...lines.map((l) => c.measureText(l).width));
    if (widest > c.canvas.width * 0.94) size *= (c.canvas.width * 0.94) / widest;
    c.font = `600 ${size}px Arial, sans-serif`;
    lines.forEach((l, i) => c.fillText(l, c.canvas.width / 2, (c.canvas.height * (i + 0.53)) / lines.length));
  });
  const o = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }));
  o.rotation.set(-Math.PI / 2, 0, turn);
  o.position.set(x, y, z); o.receiveShadow = true;
  g.add(o);
  return o;
}
function pins(g: THREE.Object3D, n: number, x: number, y: number, z: number, dir: 'x' | 'z' = 'x', h = 0.5) {
  const l = n * 0.254;
  box(g, dir === 'x' ? l : 0.24, 0.24, dir === 'x' ? 0.24 : l, MAT.black, x, y, z);
  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.06, h, 0.06), MAT.gold, n), m = new THREE.Matrix4();
  for (let i = 0; i < n; i++) {
    const o = (i - (n - 1) / 2) * 0.254;
    im.setMatrixAt(i, m.makeTranslation(x + (dir === 'x' ? o : 0), y + 0.1, z + (dir === 'z' ? o : 0)));
  }
  g.add(im);
}
function plate(l: number, d: number, r: number, slots: Vec[]) {
  const s = new THREE.Shape(), x = l / 2, z = d / 2;
  s.moveTo(-x + r, -z); s.lineTo(x - r, -z); s.absarc(x - r, -z + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x, z - r); s.absarc(x - r, z - r, r, 0, Math.PI / 2, false);
  s.lineTo(-x + r, z); s.absarc(-x + r, z - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-x, -z + r); s.absarc(-x + r, -z + r, r, Math.PI, Math.PI * 1.5, false);
  for (const [cx, cz, len] of slots) {
    const h = new THREE.Path(), a = len / 2, w = 0.32;
    h.moveTo(cx - a, cz - w); h.lineTo(cx - a, cz + w); h.lineTo(cx + a, cz + w); h.lineTo(cx + a, cz - w); h.closePath();
    s.holes.push(h);
  }
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 1 });
  geo.rotateX(Math.PI / 2);
  const o = new THREE.Mesh(geo, MAT.acrylic);
  o.position.y = 0.15; o.castShadow = true; o.receiveShadow = true;
  return o;
}
const rim = (l: number, d: number, y: number) => {
  // bright cut edge, so the clear plate still reads as a plate
  const g = new THREE.BufferGeometry().setFromPoints([[-l, -d], [l, -d], [l, d], [-l, d], [-l, -d]].map(([a, b]) => new THREE.Vector3(a / 2, y, b / 2)));
  return new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xbfd2da, transparent: true, opacity: 0.55 }));
};

const UP: Vec = [0, 1, 0];
const ESP_LEFT = ['3V3', '3V3b', 'RST', '4', '5', '6', '7', '15', '16', '17', '18', '8', '3', '46', '9', '10', '11', '12', '13', '14', '5V', 'GND'];
const ESP_RIGHT = ['GNDb', 'TX', 'RX', '1', '2', '42', '41', '40', '39', '38', '37', '36', '35', '0', '45', '48', '47', '21', '20', '19', 'GNDc', 'GNDd'];

class Robot {
  root = new THREE.Group();
  parts: Part[] = [];
  byId: Record<string, Part> = {};
  wheelsL: THREE.Object3D[] = [];
  wheelsR: THREE.Object3D[] = [];
  irLeds: THREE.Mesh[] = [];
  irSpots: THREE.Mesh[] = [];
  irBeams: THREE.Mesh[] = [];
  doors: THREE.Group[] = [];
  parcels: THREE.Group[] = [];
  horn = new THREE.Group();
  rods: THREE.Mesh[] = [];
  cone!: THREE.Mesh;
  fan!: THREE.Mesh;

  constructor() {
    this.build();
    for (const p of this.parts) this.root.add(p.group);
  }

  private part(id: string, home: Vec, explode: Vec, anchors: Record<string, [Vec, Vec?]> = {}, info = id) {
    const group = new THREE.Group();
    group.userData.part = id;
    const a: Record<string, Anchor> = {};
    for (const k in anchors) a[k] = { p: new THREE.Vector3(...anchors[k][0]), d: new THREE.Vector3(...(anchors[k][1] ?? UP)) };
    const p: Part = { id, info, step: PARTS[info].step, group, home: new THREE.Vector3(...home), explode: new THREE.Vector3(...explode), anchors: a, inst: 1, goal: 1, delay: 0, bench: 0 };
    this.parts.push(p); this.byId[id] = p;
    return group;
  }

  private build() {
    this.chassis(); this.power(); this.controller(); this.sensors(); this.delivery();
  }

  /* Step 1: lower deck, motors, wheels */
  private chassis() {
    const d1 = this.part('deck1', [0, 4.55, 0], [0, 5, 0]);
    d1.add(plate(22, 9.4, 1.2, [[-6, 3.7, 4], [6, 3.7, 4], [-6, -3.7, 4], [6, -3.7, 4]]), rim(21.4, 9.4, 0.15));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const id = `motor${sx > 0 ? 'F' : 'R'}${sz > 0 ? 'R' : 'L'}`;
      const g = this.part(id, [sx * 6, 3.25, sz * 3.55], [sx * 4, 0, sz * 8],
        { a: [[-sx * 4.0, 0.45, -sz * 0.5], [-sx * 0.6, 0.6, -sz * 0.4]], b: [[-sx * 4.0, -0.45, -sz * 0.5], [-sx * 0.6, 0.6, -sz * 0.4]] }, 'motors');
      rbox(g, 3.9, 2.2, 1.9, 0.25, MAT.yellow, -sx * 0.55, 0, 0);
      cyl(g, 0.98, 1.0, MAT.yellow, -sx * 2.7, 0, 0, 'x');
      cyl(g, 0.92, 1.0, MAT.steel, -sx * 3.4, 0, 0, 'x');
      cyl(g, 0.5, 0.25, MAT.white, -sx * 3.95, 0, 0, 'x');
      box(g, 0.12, 2.24, 0.5, MAT.black, -sx * 2.6, 0, 0);
      cyl(g, 0.27, 1.5, MAT.white, 0, 0, sz * 1.4, 'z');
      for (const y of [-0.8, 0.8]) cyl(g, 0.16, 2.0, MAT.steel, -sx * 1.9, y, 0, 'z', 0.16, 12);
      const w = this.wheel(sz);
      w.position.set(0, 0, sz * 3.3); g.add(w);
      (sz < 0 ? this.wheelsL : this.wheelsR).push(w);
    }
  }
  private wheel(side: number) {
    const w = new THREE.Group(), prof = [[2.45, -1.25], [3.05, -1.25], [3.22, -1.0], [3.25, 0], [3.22, 1.0], [3.05, 1.25], [2.45, 1.25]];
    const tyre = new THREE.Mesh(new THREE.LatheGeometry(prof.map(([a, b]) => new THREE.Vector2(a, b)), 48), MAT.rubber);
    tyre.rotation.x = Math.PI / 2; tyre.castShadow = true; w.add(tyre);
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.1, 2.3), MAT.rubber, 40), o = new THREE.Object3D();
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      o.position.set(Math.cos(a) * 3.23, Math.sin(a) * 3.23, 0); o.rotation.z = a + Math.PI / 2; o.updateMatrix(); im.setMatrixAt(i, o.matrix);
    }
    w.add(im);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.42, 0.2, 10, 48), MAT.yellow);
    ring.position.z = side * 0.95; w.add(ring);
    cyl(w, 2.45, 0.3, MAT.dark, 0, 0, -side * 0.2, 'z');
    for (let i = 0; i < 6; i++) {
      const s = box(w, 1.8, 0.5, 0.35, MAT.yellow, 0, 0, side * 0.9);
      s.position.set(Math.cos((i * Math.PI) / 3) * 1.45, Math.sin((i * Math.PI) / 3) * 1.45, side * 0.9);
      s.rotation.z = (i * Math.PI) / 3;
    }
    cyl(w, 0.75, 0.9, MAT.yellow, 0, 0, side * 0.75, 'z');
    cyl(w, 0.25, 0.1, MAT.white, 0, 0, side * 1.23, 'z');
    return w;
  }

  /* Steps 2 and 3: battery, charger, buck converter, MB102 module */
  private power() {
    const b = this.part('battery', [-5.6, 4.85, 0], [-5, 9.5, 0], { pos: [[4.0, 1.2, -1.0], [0.4, 0.8, 0]], neg: [[4.0, 1.2, 1.0], [0.4, 0.8, 0]] });
    box(b, 7.8, 0.25, 4.3, MAT.black, 0, 0.12, 0);
    for (const z of [-2.1, 2.1]) box(b, 7.8, 1.5, 0.2, MAT.black, 0, 0.75, z);
    for (const x of [-3.8, 3.8]) box(b, 0.25, 1.9, 4.3, MAT.black, x, 0.95, 0);
    box(b, 7.4, 0.7, 0.14, MAT.black, 0, 0.5, 0);
    for (const s of [-1, 1]) {
      const wrap = M(s < 0 ? 0x1fa27e : 0x1fa27e, 0.35, 0.05);
      cyl(b, 0.92, 6.4, wrap, 0, 1.2, s * 1.0, 'x');
      cyl(b, 0.9, 0.12, MAT.steel, s * 3.26, 1.2, s * 1.0, 'x');
      cyl(b, 0.35, 0.3, MAT.steel, -s * 3.36, 1.2, s * 1.0, 'x');
      label(b, s < 0 ? '18650  3.7 V  +' : '+  18650  3.7 V', 4.6, 0.62, '#f4f4ee', 0, 2.135, s * 1.0);
    }

    const c = this.part('charger', [0.9, 4.85, 0], [0, 11.5, 0], {
      bp: [[-0.85, 0.3, -1.1]], bn: [[-0.85, 0.3, 1.1]], pp: [[0.85, 0.3, -1.1]], pn: [[0.85, 0.3, 1.1]],
    });
    box(c, 2.1, 0.16, 2.9, MAT.pcbBlue, 0, 0.12, 0);
    rbox(c, 0.9, 0.32, 0.75, 0.12, MAT.steel, 0, 0.36, 1.25);
    box(c, 0.62, 0.36, 0.62, MAT.dark, 0.15, 0.36, -0.1);
    box(c, 0.5, 0.14, 0.4, MAT.black, -0.5, 0.26, 0.35);
    for (const x of [-0.85, 0.85]) for (const z of [-1.1, 1.1]) box(c, 0.3, 0.06, 0.36, MAT.gold, x, 0.22, z);
    label(c, '2S  8.4 V', 1.2, 0.34, '#ffffff', 0, 0.205, -0.8);

    const k = this.part('buck', [6.3, 4.85, 0], [6, 9.5, 0], {
      inp: [[-1.95, 0.25, -0.85]], inn: [[-1.95, 0.25, 0.85]], outp: [[1.95, 0.25, -0.85]], outn: [[1.95, 0.25, 0.85]],
    });
    box(k, 4.35, 0.16, 2.1, MAT.pcbBlue, 0, 0.12, 0);
    for (const [x, z] of [[-1.35, 0.15], [1.45, 0.2]]) {
      cyl(k, 0.42, 1.0, MAT.steel, x, 0.7, z); cyl(k, 0.425, 0.08, MAT.dark, x, 0.24, z);
    }
    box(k, 0.95, 0.42, 0.9, MAT.black, -0.5, 0.42, -0.3); box(k, 0.95, 0.08, 0.35, MAT.steel, -0.5, 0.26, 0.35);
    rbox(k, 1.05, 0.7, 1.05, 0.15, MAT.dark, 0.6, 0.55, 0.45); cyl(k, 0.3, 0.72, MAT.brass, 0.6, 0.56, 0.45);
    box(k, 0.95, 0.95, 0.42, M(0x2f74d8, 0.45), 0.55, 0.68, -0.72); cyl(k, 0.12, 0.12, MAT.brass, 0.25, 1.2, -0.72);
    for (const x of [-1.95, 1.95]) for (const z of [-0.85, 0.85]) box(k, 0.32, 0.05, 0.32, MAT.gold, x, 0.22, z);
    label(k, 'LM2596', 0.8, 0.26, '#d8d8d8', -0.5, 0.64, -0.3);

    const m = this.part('mb102psu', [5.95, 10.75, -4.4], [6, 21, -3], {
      inp: [[1.65, 0.45, -1.25], [1, 0.25, 0]], inn: [[1.65, 0.45, -0.95], [1, 0.25, 0]],
    });
    box(m, 3.3, 0.16, 5.3, MAT.pcbBlack, 0, 0, 0);
    box(m, 1.4, 1.1, 0.95, MAT.black, 1.0, 0.63, -1.15); cyl(m, 0.32, 0.1, MAT.steel, 1.72, 0.65, -1.15, 'x');
    box(m, 1.4, 0.62, 1.3, MAT.steel, 1.0, 0.4, 0.75);
    box(m, 0.75, 0.75, 0.75, MAT.white, -0.2, 0.45, 1.9); box(m, 0.42, 0.3, 0.42, M(0xd43a2c, 0.5), -0.2, 0.92, 1.9);
    for (const z of [-1.0, 0.1]) box(m, 0.65, 0.18, 0.36, MAT.black, -0.55, 0.18, z);
    for (const z of [-2.35, 2.35]) { pins(m, 3, -0.95, 0.2, z); box(m, 0.52, 0.42, 0.26, MAT.yellow, z > 0 ? -1.05 : -0.82, 0.5, z); }
    cyl(m, 0.12, 0.2, M(0x33e07a, 0.4, 0, { emissive: 0x21c466, emissiveIntensity: 1.4 }), 0.35, 0.18, 1.95);
    label(m, '3.3 V', 0.8, 0.34, '#ffffff', 0.15, 0.09, 2.42); label(m, 'OFF', 0.7, 0.34, '#ffffff', 0.1, 0.09, -2.42);
    label(m, 'MB102', 1.3, 0.34, '#ffffff', -0.85, 0.09, -1.55);
  }

  /* Steps 4 and 5: upper deck, breadboard, ESP32-S3, TB6612FNG */
  private controller() {
    const slot = (x: number): [Vec, Vec?] => [[x, 0.4, -1.15]];
    const edge = (x: number): [Vec, Vec?] => [[x, -0.1, -8.15]];
    const d2 = this.part('deck2', [0, 9.2, 0], [0, 14.5, 0], {
      slotM: slot(1.2), slotM2: slot(0.8), slotF: slot(6.6), slotF2: slot(6.2),
      leftF: edge(3.4), leftF2: edge(3.0), leftR: edge(-9.4), leftR2: edge(-9.8),
      frontA: [[9.3, 0.7, -4.2]], frontA2: [[9.2, 0.7, -3.8]], frontB: [[12.2, 0.8, -2.2]], frontB2: [[12.0, 0.8, -1.7]],
      overA: [[0.4, 3.4, -0.9]], overB: [[0.8, 3.1, -0.9]],
    });
    d2.add(plate(25, 15.6, 2.2, [[-6.5, -1.15, 4], [0.6, -1.15, 4], [7, -1.15, 4]]), rim(22, 15.6, 0.15));
    for (const x of [-9.8, 9.8]) for (const z of [-3.9, 3.9]) {
      cyl(d2, 0.3, 4.35, MAT.brass, x, -2.33, z, 'y', 0.3, 6); cyl(d2, 0.36, 0.18, MAT.steel, x, 0.24, z);
    }

    const rail = (x: number, z: number): [Vec, Vec?] => [[x, 0.95, z]];
    const bb = this.part('breadboard', [-0.5, 9.36, -4.4], [0, 17, -4], {
      v5a: rail(3.0, -2.2), v5b: rail(-8.0, -2.2), v5c: rail(3.3, -2.2), v5d: rail(1.2, -2.2),
      g5a: rail(2.75, -2.48), g5b: rail(-7.7, -2.48), g5c: rail(4.2, -2.48), g5d: rail(3.55, -2.48), g5e: rail(2.4, -2.48),
      v33a: rail(0.8, 2.48), v33b: rail(3.4, 2.48), g33a: rail(1.0, 2.2), g33b: rail(3.1, 2.2), g33c: rail(4.2, 2.2), g33d: rail(1.6, 2.2),
    });
    const top = paint(1650, 550, (c) => {
      c.fillStyle = '#f3f2ec'; c.fillRect(0, 0, 1650, 550);
      c.fillStyle = '#dddbd2'; c.fillRect(0, 262, 1650, 26); c.fillRect(0, 98, 1650, 5); c.fillRect(0, 447, 1650, 5);
      const line = (y: number, col: string) => { c.fillStyle = col; c.fillRect(30, y, 1590, 5); };
      line(12, '#2b62c9'); line(82, '#d8322c'); line(463, '#2b62c9'); line(533, '#d8322c');
      c.fillStyle = '#4b4b48';
      const hole = (x: number, y: number) => c.fillRect(x - 5, y - 5, 10, 10);
      for (let i = 0; i < 63; i++) {
        const x = 38 + i * 25.4;
        for (let r = 0; r < 5; r++) { hole(x, 128 + r * 25.4); hole(x, 320 + r * 25.4); }
        if (i % 6 !== 5 && i > 1 && i < 61) for (const y of [30, 57, 481, 508]) hole(x, y);
      }
    });
    const side = MAT.white;
    box(bb, 16.5, 0.85, 5.5, [side, side, M(0xffffff, 0.65, 0, { map: top }), side, side, side], 0, 0.43, 0);

    const ea: Record<string, [Vec, Vec?]> = {};
    const px = (i: number) => 2.67 - i * 0.254;
    ESP_LEFT.forEach((n, i) => { ea[n] = [[px(i), 0.0, -1.42], [0, 1, -0.35]]; });
    ESP_RIGHT.forEach((n, i) => { ea[n] = [[px(i), 0.0, 1.42], [0, 1, 0.35]]; });
    const e = this.part('esp32', [-5.5, 10.25, -4.4], [-6, 24, -4], ea);
    box(e, 6.3, 0.16, 2.6, MAT.pcbBlack, 0, 0.5, 0);
    for (const z of [-1.15, 1.15]) { box(e, 5.6, 0.3, 0.24, MAT.black, 0, 0.26, z); pins(e, 22, 0, 0.4, z, 'x', 0.55); }
    box(e, 2.55, 0.1, 1.8, MAT.pcbBlack, 2.2, 0.63, 0);
    rbox(e, 1.75, 0.3, 1.62, 0.06, MAT.steel, 1.75, 0.78, 0);
    label(e, 'ESP32-S3\nWROOM-1', 1.4, 0.7, '#3a3d40', 1.75, 0.94, 0);
    for (let i = 0; i < 4; i++) box(e, 0.07, 0.03, 1.3 - (i % 2) * 0.5, MAT.gold, 2.8 + i * 0.18, 0.69, 0);
    for (const z of [-0.62, 0.62]) {
      rbox(e, 0.78, 0.34, 0.92, 0.13, MAT.steel, -3.0, 0.75, z);
      rbox(e, 0.1, 0.18, 0.66, 0.04, MAT.black, -3.37, 0.75, z);
    }
    for (const z of [-0.55, 0.55]) { box(e, 0.42, 0.2, 0.34, MAT.steel, -1.85, 0.68, z); cyl(e, 0.1, 0.1, MAT.black, -1.85, 0.82, z); }
    box(e, 0.5, 0.12, 0.5, MAT.black, -0.9, 0.64, -0.35); box(e, 0.4, 0.12, 0.3, MAT.black, -0.9, 0.64, 0.45);
    cyl(e, 0.14, 0.12, M(0xffffff, 0.4, 0, { emissive: 0x4fc3ff, emissiveIntensity: 1.2 }), -0.2, 0.64, 0.35);
    label(e, 'UART     USB', 1.7, 0.24, '#ffffff', -2.35, 0.59, 0, Math.PI / 2);

    const da: Record<string, [Vec, Vec?]> = {};
    ['PWMA', 'AIN2', 'AIN1', 'STBY', 'BIN1', 'BIN2', 'PWMB', 'GNDx'].forEach((n, i) => { da[n] = [[-0.89 + i * 0.254, 0, -1.3], [0, 1, -0.35]]; });
    ['VM', 'VCC', 'GND', 'AO1', 'AO2', 'BO2', 'BO1', 'GNDy'].forEach((n, i) => { da[n] = [[-0.89 + i * 0.254, 0, 1.3], [0, 1, 0.35]]; });
    const t = this.part('driver', [-0.6, 10.25, -4.4], [0, 25.5, -4], da);
    box(t, 2.1, 0.16, 2.1, MAT.pcbRed, 0, 0.5, 0);
    for (const z of [-0.9, 0.9]) { box(t, 2.05, 0.3, 0.24, MAT.black, 0, 0.26, z); pins(t, 8, 0, 0.4, z, 'x', 0.55); }
    box(t, 0.95, 0.16, 0.8, MAT.black, 0, 0.66, 0); label(t, 'TB6612\nFNG', 0.82, 0.5, '#d8d8d8', 0, 0.75, 0);
    for (const x of [-0.78, 0.78]) box(t, 0.2, 0.18, 0.36, MAT.tan, x, 0.66, 0.1);
  }

  /* Step 6: IR array, sonar, divider */
  private sensors() {
    const ia: Record<string, [Vec, Vec?]> = { vcc: [[-1.8, 1.05, 3.3], [-0.3, 1, 0]], gnd: [[-1.8, 1.05, 2.9], [-0.3, 1, 0]] };
    for (let i = 0; i < 5; i++) ia[`do${i + 1}`] = [[-1.75, 0.35, (i - 2) * 1.6], [-1, 0.5, 0]];
    const g = this.part('ir', [11.6, 1.75, 0], [9, 0.4, 0], ia);
    box(g, 0.7, 0.3, 8.6, MAT.dark, -0.9, 0.78, 0);
    for (const z of [-3.4, 3.4]) box(g, 0.7, 2.0, 0.3, MAT.dark, -0.9, 1.8, z);
    for (let i = 0; i < 5; i++) {
      const s = new THREE.Group();
      s.position.set(0, 0.35, (i - 2) * 1.6); s.rotation.z = -0.1; g.add(s);
      box(s, 3.3, 0.14, 1.36, MAT.pcbBlue, 0, 0, 0);
      box(s, 0.62, 0.62, 1.0, MAT.black, 1.4, -0.34, 0);
      cyl(s, 0.2, 0.2, M(0x6fa8ff, 0.2, 0, { emissive: 0x2b4c9c, emissiveIntensity: 0.6 }), 1.4, -0.68, -0.24, 'y', 0.2, 16);
      cyl(s, 0.2, 0.2, MAT.black, 1.4, -0.68, 0.24, 'y', 0.2, 16);
      box(s, 0.55, 0.42, 0.55, M(0x2f74d8, 0.45), -0.35, 0.28, 0.2); cyl(s, 0.14, 0.06, MAT.brass, -0.35, 0.52, 0.2);
      box(s, 0.5, 0.14, 0.42, MAT.black, 0.35, 0.14, -0.2);
      pins(s, 4, -1.5, 0.16, 0, 'z', 0.4);
      const led = cyl(s, 0.17, 0.24, new THREE.MeshStandardMaterial({ color: 0x3a4a40, emissive: 0x2dff8a, emissiveIntensity: 0, roughness: 0.3 }), 1.15, 0.2, 0.35, 'y', 0.15, 16);
      this.irLeds.push(led);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.55, 1, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0xff5a4a, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }));
      beam.scale.y = 1.05; beam.position.set(CFG.irX - 11.6, -1.75 + 0.55, (i - 2) * 1.6); g.add(beam); this.irBeams.push(beam);
      const spot = new THREE.Mesh(new THREE.RingGeometry(0.38, 0.62, 28), new THREE.MeshBasicMaterial({ color: 0xff5a4a, transparent: true, depthWrite: false }));
      spot.rotation.x = -Math.PI / 2; spot.position.set(CFG.irX - 11.6, -1.75 + 0.07, (i - 2) * 1.6); spot.renderOrder = 4; g.add(spot); this.irSpots.push(spot);
    }

    const s = this.part('sonar', [12.6, 7.1, 0], [10, 4, 0], {
      vcc: [[-0.15, -0.6, -0.38], [-1, 0.2, 0]], trig: [[-0.15, -0.6, -0.13], [-1, 0.2, 0]], echo: [[-0.15, -0.6, 0.13], [-1, 0.2, 0]], gnd: [[-0.15, -0.6, 0.38], [-1, 0.2, 0]],
    });
    box(s, 0.16, 2.1, 4.6, MAT.pcbBlue, 0, 0, 0);
    const mesh = paint(128, 128, (c) => { c.fillStyle = '#55595e'; c.fillRect(0, 0, 128, 128); c.fillStyle = '#17181a'; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) c.fillRect(x * 8 + 2, y * 8 + 2, 5, 5); });
    for (const z of [-1.3, 1.3]) {
      cyl(s, 0.82, 1.2, MAT.steel, 0.68, 0.05, z, 'x', 0.82, 40);
      cyl(s, 0.68, 0.04, M(0xffffff, 0.6, 0.4, { map: mesh }), 1.29, 0.05, z, 'x', 0.68, 40);
      const lip = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.08, 10, 40), MAT.steel); lip.rotation.y = Math.PI / 2; lip.position.set(1.28, 0.05, z); s.add(lip);
    }
    box(s, 0.26, 0.34, 0.95, MAT.steel, 0.2, 0.75, 0);
    box(s, 0.24, 0.24, 1.02, MAT.black, -0.15, -0.8, 0);
    box(s, 0.3, 1.0, 5.4, MAT.dark, -0.28, 0.85, 0); box(s, 1.6, 0.22, 5.4, MAT.dark, -1.0, 1.45, 0);
    this.cone = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 48, 1, true).rotateZ(Math.PI / 2).translate(0.5, 0, 0), new THREE.MeshBasicMaterial({ color: 0x38c6e0, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
    this.cone.position.set(1.4, 0, 0); this.cone.renderOrder = 6; s.add(this.cone);
    const f = new THREE.CircleGeometry(1, 32, -CFG.sonarHalfAngle, CFG.sonarHalfAngle * 2).rotateX(-Math.PI / 2);
    this.fan = new THREE.Mesh(f, new THREE.MeshBasicMaterial({ color: 0x38c6e0, transparent: true, opacity: 0.3, depthWrite: false }));
    this.fan.position.set(1.4, -7.04, 0); this.fan.renderOrder = 3; s.add(this.fan);

    const v = this.part('divider', [2.3, 10.25, -4.4], [3, 20, -4], { in: [[-1.0, 0, 0.75]], mid: [[0.15, 0, 0.75]], gnd: [[1.25, 0, 0.75], [0, 1, -0.4]] });
    const resistor = (x: number, bands: number[]) => {
      const r = new THREE.Group(); r.position.set(x, 0.45, 0.3); v.add(r);
      cyl(r, 0.14, 0.56, MAT.tan, 0, 0, 0, 'x', 0.14, 18);
      for (const q of [-0.26, 0.26]) { const o = new THREE.Mesh(new THREE.SphereGeometry(0.18, 18, 12), MAT.tan); o.position.x = q; r.add(o); }
      bands.forEach((c, i) => cyl(r, i === 0 || i === 3 ? 0.186 : 0.148, 0.07, M(c, 0.5), [-0.27, -0.1, 0.05, 0.27][i], 0, 0, 'x', i === 0 || i === 3 ? 0.186 : 0.148, 18));
      cyl(r, 0.03, 1.1, MAT.steel, 0, 0, 0, 'x', 0.03, 8);
      for (const q of [-0.54, 0.54]) cyl(r, 0.03, 0.5, MAT.steel, q, -0.23, 0, 'y', 0.03, 8);
    };
    resistor(-0.45, [0x7a4a22, 0x111111, 0xc8281e, 0xcfa035]);
    resistor(0.7, [0xc8281e, 0x111111, 0xc8281e, 0xcfa035]);
  }

  /* Step 7: tray, hatches, servo, parcels */
  private delivery() {
    const t = this.part('tray', [-0.5, 9.36, 3.4], [0, 19, 7]);
    const back = 4.7;
    box(t, 16.2, back, 0.25, MAT.shell, 0, back / 2, -4.0);
    for (const x of [-8, 0, 8]) {
      const sh = new THREE.Shape(); sh.moveTo(-4.1, 0); sh.lineTo(4.0, 0); sh.lineTo(4.0, 4.6); sh.lineTo(-4.1, 4.7); sh.closePath();
      const m = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.25, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(0.125, 0, 0), MAT.shell);
      m.position.x = x; m.castShadow = m.receiveShadow = true; t.add(m);
    }
    const ramp = box(t, 15.9, 0.2, 8.5, MAT.shell, 0, 1.75, 0); ramp.rotation.x = Math.atan2(2.9, 8);
    for (const i of [0, 1]) {
      const d = new THREE.Group(); d.position.set(i === 0 ? 4 : -4, 0.4, 4.15);
      const m = box(d, 7.6, 4.2, 0.22, MAT.yellow, 0, 2.1, 0); m.castShadow = true;
      box(d, 1.1, 0.35, 0.3, MAT.dark, i === 0 ? -2.9 : 2.9, 3.9, 0.12);
      label(d, i === 0 ? 'A' : 'B', 2.2, 2.2, '#17181a', 0, 2.1, 0.12).rotation.set(0, 0, 0);
      cyl(d, 0.14, 7.6, MAT.steel, 0, 0, 0, 'x', 0.14, 12);
      t.add(d); this.doors.push(d);
    }
    const s = this.part('servo', [-0.5, 15.1, 5.9], [0, 24, 14], { sig: [[0.5, 0.1, -1.25], [0, 0.3, -1]], vp: [[0.5, 0, -1.25], [0, 0.3, -1]], gnd: [[0.5, -0.1, -1.25], [0, 0.3, -1]] });
    box(s, 2.25, 1.2, 2.2, MAT.servo, 0.5, 0, 0); box(s, 3.2, 1.2, 0.25, MAT.servo, 0.5, 0, 0.45);
    cyl(s, 0.58, 0.4, MAT.servo, 0, 0, 1.28, 'z'); cyl(s, 0.22, 0.3, MAT.white, 0, 0, 1.6, 'z');
    label(s, 'SG90', 1.2, 0.5, '#ffffff', 0.5, 0.61, -0.35);
    box(s, 3.6, 0.25, 1.8, MAT.dark, 0.5, -0.74, -0.1);
    this.horn.position.set(0, 0, 1.78); s.add(this.horn);
    rbox(this.horn, 3.2, 0.46, 0.16, 0.07, MAT.white); cyl(this.horn, 0.36, 0.24, MAT.white, 0, 0, 0, 'z'); cyl(this.horn, 0.1, 0.28, MAT.steel, 0, 0, 0.02, 'z');
    for (let i = 0; i < 2; i++) this.rods.push(cyl(s, 0.07, 1, MAT.steel, 0, 0, 0, 'y', 0.07, 8));
    for (let i = 0; i < 2; i++) {
      const p = new THREE.Group();
      rbox(p, 4.6, 3.3, 4.2, 0.12, MAT.cardboard); box(p, 4.62, 0.02, 0.8, M(0xe3c79a, 0.5), 0, 1.655, 0); box(p, 4.62, 1.0, 0.8, M(0xe3c79a, 0.5), 0, 1.18, 0).scale.z = 0.99;
      label(p, 'DELIVERY', 2.6, 0.7, '#5b3b1e', 0, 1.67, 1.3);
      this.parcels.push(p);
    }
  }

  setHatch(open: [number, number], servo: number) {
    this.horn.rotation.z = -((90 - servo) * Math.PI) / 180;
    this.doors.forEach((d, i) => { d.rotation.x = open[i] * 2.18; });
    // rods from the horn tips to the top inner corner of each hatch, in servo space
    const s = this.byId.servo.group, t = this.byId.tray.group;
    this.rods.forEach((rod, i) => {
      const sx = i === 0 ? 1 : -1, a = -((90 - servo) * Math.PI) / 180;
      const from = new THREE.Vector3(Math.cos(a) * 1.4 * sx, Math.sin(a) * 1.4 * sx, 1.92);
      const d = this.doors[i], y = 3.9, r = d.rotation.x;
      const to = new THREE.Vector3(d.position.x - sx * 2.9, d.position.y + Math.cos(r) * y, d.position.z + Math.sin(r) * y + 0.25).add(t.position).sub(s.position);
      rod.position.copy(from).add(to).multiplyScalar(0.5);
      rod.scale.y = from.distanceTo(to);
      rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    });
  }
}

/* ---- Jumper wires -------------------------------------------------- */

const stripe = (() => {
  let t: THREE.Texture | null = null;
  return () => {
    if (!t) {
      t = paint(64, 4, (c) => { c.fillStyle = '#ff7a2a'; c.fillRect(0, 0, 64, 4); c.fillStyle = '#c4200f'; c.fillRect(0, 0, 28, 4); });
      t.wrapS = THREE.RepeatWrapping;
    }
    return t;
  };
})();

interface Wire { def: WireDef; mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; ends: [string, string] }

class Harness {
  root = new THREE.Group();
  wires: Wire[] = [];
  constructor(private robot: Robot) {
    for (const def of WIRES) {
      const rail = def[0];
      const mat = new THREE.MeshStandardMaterial({ color: rail === 'vm' ? 0xffffff : RAILS[rail].hex, map: rail === 'vm' ? stripe() : null, roughness: 0.45, transparent: true });
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
      mesh.castShadow = true;
      const ends: [string, string] = [def[1].split('.')[0], def[2].split('.')[0]];
      this.wires.push({ def, mesh, mat, ends });
      this.root.add(mesh);
    }
  }
  private at(ref: string): Anchor {
    const [id, name] = [ref.slice(0, ref.indexOf('.')), ref.slice(ref.indexOf('.') + 1)];
    const part = this.robot.byId[id], a = part?.anchors[name];
    if (!a) throw new Error(`Unknown anchor ${ref}`);
    return { p: a.p.clone().add(part.group.position), d: a.d.clone().normalize() };
  }
  /** Rebuilds every curve so the wires follow the parts while they move. */
  update() {
    this.wires.forEach((w, i) => {
      const [rail, from, to, via] = w.def, a = this.at(from), b = this.at(to);
      const ready = [from, to, ...(via ?? [])].every((r) => { const p = this.robot.byId[r.split('.')[0]]; return p.inst > 0.985 && p.bench < 0.01; });
      w.mesh.userData.ready = ready;
      if (!ready) return;
      const flat = Math.hypot(a.p.x - b.p.x, a.p.z - b.p.z);
      const lift = via ? 0.7 : clamp(0.5 + flat * 0.22, 0.6, 2.2) + (i % 5) * 0.12;
      const pts = [a.p, a.p.clone().addScaledVector(a.d, lift)];
      via?.forEach((v, k) => pts.push(this.at(v).p.add(new THREE.Vector3(((i % 4) - 1.5) * 0.14, (i % 3) * 0.12, k * 0.05))));
      pts.push(b.p.clone().addScaledVector(b.d, lift), b.p);
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal'), len = curve.getLength();
      const r = rail === 'vm' ? 0.105 : rail === 'sig' ? 0.072 : 0.085;
      const geo = new THREE.TubeGeometry(curve, Math.round(clamp(len * 2.4, 18, 80)), r, 7);
      if (rail === 'vm') {
        const uv = geo.attributes.uv as THREE.BufferAttribute;
        for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * (len / 0.9));
      }
      w.mesh.geometry.dispose();
      w.mesh.geometry = geo;
    });
  }
}

/* ---- Scene, cameras, recording ------------------------------------- */

type Cam = 'auto' | 'orbit' | 'follow' | 'sensor' | 'top';

interface Telemetry {
  status: Status; ir: boolean[]; dist: number | null; dl: number; dr: number; servo: number;
  queue: number[]; target: number | null; picked: number[]; tap: string; chapter: number; t: number;
  scripted: boolean; done: boolean; cmd: Cmd; blocked: boolean; obstacle: boolean; playing: boolean; recording: number;
}
interface EngineEvents {
  onTelemetry(t: Telemetry): void;
  onSelect(info: string | null): void;
  onHover(h: { info: string; x: number; y: number } | null): void;
  onCam(c: Cam): void;
  onClip(blob: Blob, ext: string): void;
}

const CORAL = 0xff5a47, GREEN = 0x1fd07a, SKY = 0x38c6e0;
const BENCH = new THREE.Vector3(7, 0.35, -17);
const easeOut = (k: number) => 1 - (1 - k) ** 3;
const STATUS_COLOR: Record<Status, string> = {
  IDLE: '#b9bdc1', 'EN ROUTE': '#3ddc8a', 'OBSTACLE DETECTED': '#ff6b57', UNLOADING: '#f7cb2d', MANUAL: '#58cfe6',
};
const FX_LAYER = 1; // glows and cones: not picked, not reflected
const REC_W = 1920, REC_H = 1080;

class Engine {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(34, 1, 1, 1600);
  controls: OrbitControls;
  robot = new Robot();
  harness: Harness;
  mode: Mode = 'build';
  sim = newSim(true);
  playing = false;
  cam: Cam = 'orbit';
  stepNow = 7;
  explode = 0;
  explodeGoal = 0;
  wiresOn = true;
  rails = new Set<Rail>(['vm', 'v5', 'v33', 'gnd', 'sig']);
  selected: string | null = null;
  inset = { right: 0, bottom: 0, top: 0 };
  assembling = 0;
  readonly storyLength = STORY.length;

  private stage = new THREE.Group();
  private track = new THREE.Group();
  private mirrors: THREE.Object3D[] = [];
  private key = new THREE.DirectionalLight(0xfff4e6, 3.1);
  private obstacle = new THREE.Group();
  private outline: THREE.LineSegments;
  private bounds: Record<string, THREE.Box3> = {};
  private look = new THREE.Vector3();
  private shot = '';
  private cut = true;
  private acc = 0;
  private teleAt = 0;
  private last = 0;
  private raf = 0;
  private dirty = true;
  private pointer: { x: number; y: number } | null = null;
  private down: { x: number; y: number } | null = null;
  private hatchTest = -1;
  private size = { w: 1, h: 1 };
  private comp: HTMLCanvasElement | null = null;
  private rec: MediaRecorder | null = null;
  private recStart = 0;
  private ro: ResizeObserver;
  private offs: (() => void)[] = [];

  constructor(private canvas: HTMLCanvasElement, private host: HTMLElement, private ev: EngineEvents) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.setClearColor(0x000000, 0);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.02;
    this.scene.background = new THREE.Color(0x2a2b2e);
    this.scene.fog = new THREE.Fog(0x2a2b2e, 300, 760);
    const pm = new THREE.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.42;
    this.camera.layers.enable(FX_LAYER);

    this.lights(); this.buildStage(); this.buildTrack();
    this.scene.add(this.robot.root);
    this.harness = new Harness(this.robot);
    this.robot.root.add(this.harness.root);
    for (const o of [...this.robot.irBeams, ...this.robot.irSpots, this.robot.cone, this.robot.fan]) o.layers.set(FX_LAYER);
    for (const p of this.robot.parts) this.bounds[p.id] = this.localBounds(p.group);
    this.outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false }));
    this.outline.layers.set(FX_LAYER); this.outline.renderOrder = 9; this.outline.visible = false;
    this.robot.root.add(this.outline);
    for (const p of this.robot.parcels) this.scene.add(p);

    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, minDistance: 14, maxDistance: 420, maxPolarAngle: Math.PI * 0.495, zoomSpeed: 0.8 });
    this.controls.addEventListener('start', () => { if (this.cam !== 'orbit') { this.cam = 'orbit'; this.controls.target.copy(this.look); this.ev.onCam('orbit'); } });

    const on = (t: EventTarget, n: string, f: (e: any) => void) => { t.addEventListener(n, f); this.offs.push(() => t.removeEventListener(n, f)); };
    on(canvas, 'pointermove', (e: PointerEvent) => { if (e.pointerType === 'mouse' && !e.buttons) this.pointer = { x: e.clientX, y: e.clientY }; });
    on(canvas, 'pointerleave', () => { this.pointer = null; this.ev.onHover(null); });
    on(canvas, 'pointerdown', (e: PointerEvent) => { this.down = { x: e.clientX, y: e.clientY }; this.pointer = null; this.ev.onHover(null); });
    on(canvas, 'pointerup', (e: PointerEvent) => {
      if (this.down && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) < 6 && !this.rec) this.select(this.pick(e.clientX, e.clientY));
      this.down = null;
    });
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.setMode('build');
  }

  start() {
    this.last = performance.now();
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      this.frame(Math.min(0.1, (now - this.last) / 1000));
      this.last = now;
    };
    this.raf = requestAnimationFrame(loop);
  }
  halt() { cancelAnimationFrame(this.raf); }
  dispose() { this.halt(); this.ro.disconnect(); this.offs.forEach((f) => f()); this.controls.dispose(); this.renderer.dispose(); }

  private localBounds(g: THREE.Group) {
    const b = new THREE.Box3(), t = new THREE.Box3();
    g.position.set(0, 0, 0); g.updateMatrixWorld(true);
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry || (m as any).isInstancedMesh || !m.layers.isEnabled(0)) return;
      m.geometry.computeBoundingBox();
      b.union(t.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld));
    });
    return b;
  }

  private lights() {
    this.scene.add(new THREE.HemisphereLight(0xdfe8f2, 0x2a2622, 0.55));
    const k = this.key;
    k.castShadow = true; k.shadow.mapSize.set(2048, 2048); k.shadow.bias = -0.0004; k.shadow.normalBias = 0.04; k.shadow.radius = 5;
    this.scene.add(k, k.target);
    const rimLight = new THREE.DirectionalLight(0xbfd6ff, 1.1); rimLight.position.set(-60, 50, -110); this.scene.add(rimLight);
  }

  /** A faint planar reflection laid over the ground, stronger at low viewing angles. */
  private mirror(geo: THREE.BufferGeometry, y: number, strength: number) {
    const m = new Reflector(geo, {
      textureWidth: 1024, textureHeight: 1024, clipBias: 0.003,
      shader: {
        name: 'SoftReflection',
        uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } } as any,
        vertexShader: `uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW;
          void main(){ vUv = textureMatrix * vec4(position,1.); vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: `uniform vec3 color; uniform sampler2D tDiffuse; varying vec4 vUv; varying vec3 vW;
          void main(){ vec2 uv = vUv.xy / vUv.w; vec4 c = vec4(0.); float b = .0022;
            for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++) c += texture2D(tDiffuse, uv + vec2(float(i),float(j))*b);
            c /= 9.; float f = pow(1. - abs(normalize(cameraPosition - vW).y), 2.);
            gl_FragColor = vec4(c.rgb / max(c.a,.001), c.a * ${strength.toFixed(3)} * (.35 + f));
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      },
    });
    const mat = m.material as THREE.ShaderMaterial;
    mat.transparent = true; mat.depthWrite = false;
    const render = m.onBeforeRender;
    m.onBeforeRender = (...a) => {
      const bg = this.scene.background; this.scene.background = null;
      render.apply(m, a);
      this.scene.background = bg;
    };
    m.rotation.x = -Math.PI / 2; m.position.y = y; m.renderOrder = 2;
    this.mirrors.push(m);
    return m;
  }

  private buildStage() {
    const floor = new THREE.Mesh(new THREE.CircleGeometry(900, 64), M(0x202124, 0.8, 0.05));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -1.3; floor.receiveShadow = true;
    this.scene.add(floor);
    const disc = cyl(this.stage, 27, 1.2, M(0x2b2d30, 0.55, 0.1), 0, -0.6, 0, 'y', 27.4, 96); disc.castShadow = false;
    const ring = new THREE.Mesh(new THREE.RingGeometry(25.6, 25.8, 96), new THREE.MeshBasicMaterial({ color: 0x5b5f64 }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.015; this.stage.add(ring);
    label(this.stage, 'FRONT', 5, 1.5, '#8d9298', 22.4, 0.02, 0, Math.PI / 2);
    this.stage.add(this.mirror(new THREE.CircleGeometry(27, 64), 0.03, 0.34));
    this.scene.add(this.stage);
  }

  private buildTrack() {
    const g = this.track;
    const b = rbox(g, BOARD.w, 1.2, BOARD.d, 0.3, M(0xf4f3ee, 0.55), 0, -0.6, 0); b.castShadow = false;
    // tape ribbon
    const pos: number[] = [], idx: number[] = [], n = TRACK.length;
    TRACK.forEach((p, i) => {
      const q = TRACK[(i + n - 1) % n], tx = p.tx + q.tx, tz = p.tz + q.tz, l = Math.hypot(tx, tz), h = TAPE / 2;
      pos.push(p.x - (tz / l) * h, 0, p.z + (tx / l) * h, p.x + (tz / l) * h, 0, p.z - (tx / l) * h);
      const a = i * 2, c = ((i + 1) % n) * 2;
      idx.push(a, c, a + 1, c, c + 1, a + 1);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    const tape = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x0d0d0e, roughness: 0.95, side: THREE.DoubleSide }));
    tape.position.y = 0.025; tape.receiveShadow = true; g.add(tape);

    const names = ['HOME / START', 'STATION A', 'STATION B'];
    STATIONS.forEach((s, i) => {
      const turn = Math.atan2(-s.tz, s.tx);
      const c = new THREE.Mesh(new THREE.BoxGeometry(TAPE, 0.03, CROSS_LEN), MAT.tape);
      c.position.set(s.x, 0.02, s.z); c.rotation.y = turn; c.receiveShadow = true; g.add(c);
      const inx = s.tz, inz = -s.tx; // toward the inside of the loop
      const off = i === 0 ? 21 : 27;
      label(g, names[i], 34, 6, '#2b2d30', s.x + inx * off, 0.03, s.z + inz * off);
      if (i === 0) return;
      // drop bin beside the parked robot
      const bin = new THREE.Group(), p = this.binPose(i);
      bin.position.set(p.x, 0, p.z); bin.rotation.y = turn; g.add(bin);
      const col = M(0x3a3d41, 0.6);
      box(bin, 18, 0.4, 10, col, 0, 0.2, 0);
      for (const z of [-5, 5]) box(bin, 18, z < 0 ? 2.6 : 4.4, 0.35, col, 0, z < 0 ? 1.3 : 2.2, z);
      for (const x of [-9, 9]) box(bin, 0.35, 3.4, 10, col, x, 1.7, 0);
      label(bin, i === 1 ? 'A' : 'B', 3.4, 3.4, '#ffffff', 0, 2.2, 5.2).rotation.set(0, 0, 0);
    });

    const cb = this.obstacle;
    rbox(cb, 10, 9.5, 10, 0.2, M(0xe4573d, 0.7), 0, 4.75, 0);
    box(cb, 10.03, 9.52, 1.6, M(0xf4f0e6, 0.6), 0, 4.76, 0);
    g.add(cb);
    g.add(this.mirror(new THREE.PlaneGeometry(BOARD.w - 0.8, BOARD.d - 0.8), 0.045, 0.2));
    this.scene.add(g);
  }

  private binPose(station: number) {
    const s = STATIONS[station], back = CFG.irX - 1.8 + 0.5, out = 17;
    return { x: s.x - s.tx * back - s.tz * out, z: s.z - s.tz * back + s.tx * out, turn: Math.atan2(-s.tz, s.tx) };
  }

  /* ---- Commands from the UI ---- */

  setMode(m: Mode) {
    const was = this.mode;
    this.mode = m;
    this.stage.visible = m === 'build'; this.track.visible = m !== 'build';
    this.shot = ''; this.cut = true; this.hatchTest = -1;
    if (m === 'build') {
      this.playing = false; this.cam = 'orbit';
      this.homeView();
      this.robot.root.position.set(0, 0, 0); this.robot.root.rotation.y = 0;
      this.robot.setHatch([0, 0], 90);
      this.robot.parcels.forEach((p) => { p.visible = false; });
    } else {
      this.explode = this.explodeGoal = 0; this.assembling = 0;
      this.robot.parts.forEach((p) => { p.inst = p.goal = 1; p.bench = 0; });
      this.dirty = true;
      if (m === 'demo') { this.restart(); this.cam = 'auto'; }
      else {
        if (was === 'build') this.sim = newSim(false);
        Object.assign(this.sim, { scripted: false, manual: true, cmd: 'S', status: 'MANUAL', queue: [], picked: [], target: null, servoGoal: 90, tap: '', done: false });
        this.playing = true; this.cam = 'follow';
      }
    }
    if (m === 'build') this.setStep(this.stepNow, true);
    this.key.shadow.camera.left = this.key.shadow.camera.bottom = m === 'build' ? -46 : -70;
    this.key.shadow.camera.right = this.key.shadow.camera.top = m === 'build' ? 46 : 70;
    this.key.shadow.camera.far = 420; this.key.shadow.camera.updateProjectionMatrix();
    this.ev.onCam(this.cam);
    this.tell(true);
  }
  private homeView() {
    // from the front left, where the breadboard and its wiring face the camera
    this.camera.position.set(38, 40, -50); this.controls.target.set(0, 6, 0); this.framed = 0;
    this.frameExplode(this.explode);
  }
  private framed = 0;
  /** Lifts and backs off the camera as the model spreads out, keeping the viewer's own angle. */
  private frameExplode(e: number) {
    const t = this.controls.target, off = this.camera.position.clone().sub(t).multiplyScalar((1 + 0.72 * e) / (1 + 0.72 * this.framed));
    t.y += (e - this.framed) * 13; this.framed = e;
    this.camera.position.copy(t).add(off);
  }
  setCam(c: Cam) {
    this.cam = c; this.shot = ''; this.cut = true;
    if (c === 'orbit') {
      if (this.mode === 'build') { this.homeView(); }
      else { this.camera.position.set(-30, 120, 185); this.controls.target.set(0, 0, 4); }
    }
    this.ev.onCam(c);
  }
  setStep(n: number, instant = false) {
    this.stepNow = n;
    let k = 0;
    for (const p of this.robot.parts) {
      const show = p.step <= n;
      if (show && p.goal === 0) p.delay = 0.12 * k++;
      p.goal = show ? 1 : 0;
      if (instant) { p.inst = p.goal; p.delay = 0; }
    }
    if (this.selected && PARTS[this.selected].step > n) this.select(null);
    this.dirty = true;
  }
  select(info: string | null) { this.selected = info; this.ev.onSelect(info); }
  testHatch() { this.hatchTest = 0; }
  restart() { this.sim = newSim(true); this.playing = true; this.shot = ''; this.cut = true; this.tell(true); }
  play(on: boolean) { if (on && this.sim.scripted && this.sim.done) this.restart(); else this.playing = on; this.tell(true); }
  seek(t: number) { this.sim = storyAt(clamp(t, 0, STORY.length - 0.05)); this.shot = ''; this.cut = true; this.tell(true); }
  /** Leave the storyboard with the robot parked at Home, ready for the viewer's own orders. */
  goLive() { this.sim = newSim(false); this.playing = true; this.cut = true; this.shot = ''; this.tell(true); }
  togglePick(station: number) {
    if (this.sim.scripted) this.goLive();
    const p = this.sim.picked;
    this.sim.picked = p.includes(station) ? p.filter((x) => x !== station) : [...p, station];
    this.tell(true);
  }
  dispatch() { send(this.sim, this.sim.picked); this.playing = true; this.tell(true); }
  toggleObstacle() {
    this.sim.scripted = false; this.sim.tap = ''; this.playing = true;
    if (this.sim.obs.goal) this.sim.obs.goal = 0; else placeObstacle(this.sim);
    this.tell(true);
  }
  drive(c: Cmd) { if (this.mode === 'manual') { this.sim.cmd = c; this.playing = true; this.tell(true); } }
  parkHome() { this.sim = newSim(false); if (this.mode === 'manual') { this.sim.manual = true; this.sim.status = 'MANUAL'; } this.cut = true; this.tell(true); }

  /* ---- Per-frame work ---- */

  frame(dt: number) {
    if (this.mode === 'build') this.animateBuild(dt);
    else {
      if (this.playing && !this.sim.done) {
        this.acc += dt;
        while (this.acc >= CFG.dt) { step(this.sim); this.acc -= CFG.dt; }
        if (this.sim.done) {
          this.playing = false;
          if (this.rec) setTimeout(() => this.stopRecording(), 600);
        }
      }
      this.applySim();
    }
    this.layout();
    this.moveCamera(dt);
    this.highlight();
    const t = this.mode === 'build' ? new THREE.Vector3(0, 6, 0) : this.robot.root.position;
    this.key.target.position.copy(t); this.key.position.set(t.x - 55, 130, t.z + 70);
    this.hover();
    this.renderer.render(this.scene, this.camera);
    if (this.comp) this.compose();
    this.tell(false);
  }

  private animateBuild(dt: number) {
    if (Math.abs(this.explodeGoal - this.explode) > 1e-4) { this.explode += (this.explodeGoal - this.explode) * (1 - Math.exp(-dt * 9)); this.dirty = true; this.frameExplode(this.explode); }
    const psu = this.robot.byId.mb102psu, waiting = this.stepNow === 3 ? 1 : 0;
    if (psu.bench !== waiting) {
      psu.bench = psu.inst < 0.02 ? waiting : clamp(psu.bench + Math.sign(waiting - psu.bench) * dt * 1.4, 0, 1);
      this.dirty = true;
    }
    for (const p of this.robot.parts) {
      if (p.inst === p.goal) continue;
      if (p.delay > 0) { p.delay -= dt; continue; }
      p.inst = clamp(p.inst + Math.sign(p.goal - p.inst) * dt * (p.goal ? 1.25 : 2.4), 0, 1);
      this.dirty = true;
    }
    if (this.hatchTest >= 0) {
      this.hatchTest += dt;
      const t = this.hatchTest, s = t < 0.8 ? 90 - 90 * easeOut(t / 0.8) : t < 1.5 ? 0 : t < 2.3 ? 90 * easeOut((t - 1.5) / 0.8) : t < 3.1 ? 90 + 90 * easeOut((t - 2.3) / 0.8) : t < 3.8 ? 180 : t < 4.6 ? 180 - 90 * easeOut((t - 3.8) / 0.8) : 90;
      this.robot.setHatch([clamp((90 - s) / 90, 0, 1), clamp((s - 90) / 90, 0, 1)], s);
      if (t > 4.6) this.hatchTest = -1;
    }
    for (const o of [...this.robot.irBeams, ...this.robot.irSpots, this.robot.cone, this.robot.fan]) o.visible = false;
    for (const l of this.robot.irLeds) (l.material as THREE.MeshStandardMaterial).emissiveIntensity = 0;
  }

  private layout() {
    if (this.dirty) {
      for (const p of this.robot.parts) {
        p.group.position.copy(p.home).addScaledVector(p.explode, this.explode);
        if (p.bench) p.group.position.lerp(BENCH, easeOut(p.bench));
        p.group.position.y += (1 - easeOut(p.inst)) * 16;
        p.group.visible = p.inst > 0.02;
      }
      this.harness.update();
      if (this.mode !== 'build') this.robot.setHatch([hatchOpen(this.sim, 0), hatchOpen(this.sim, 1)], this.sim.servo);
      else if (this.hatchTest < 0) this.robot.setHatch([0, 0], 90);
      this.dirty = false;
    }
    const sel = this.selected;
    for (const w of this.harness.wires) {
      const mine = !sel || w.ends.some((e) => this.robot.byId[e].info === sel);
      w.mesh.visible = this.wiresOn && w.mesh.userData.ready && this.rails.has(w.def[0]);
      w.mat.opacity = mine ? 1 : 0.1; w.mat.depthWrite = mine; w.mesh.castShadow = mine;
    }
  }

  private applySim() {
    const s = this.sim, R = this.robot, f = fwd(s), rt = right(s);
    R.root.position.set(s.x, 0, s.z); R.root.rotation.y = s.th;
    R.wheelsL.forEach((w) => { w.rotation.z = -s.wl; }); R.wheelsR.forEach((w) => { w.rotation.z = -s.wr; });
    R.setHatch([hatchOpen(s, 0), hatchOpen(s, 1)], s.servo);
    s.ir.forEach((black, i) => {
      (R.irLeds[i].material as THREE.MeshStandardMaterial).emissiveIntensity = black ? 1.5 : 0;
      for (const o of [R.irSpots[i], R.irBeams[i]]) {
        o.visible = true;
        const m = o.material as THREE.MeshBasicMaterial;
        m.color.setHex(black ? GREEN : 0xff7a6a);
        m.opacity = o === R.irSpots[i] ? (black ? 1 : 0.55) : black ? 0.55 : 0.16;
      }
    });
    const hot = s.dist !== null && s.dist < CFG.resumeAt, len = s.dist === null ? 20 : Math.min(34, s.dist + 1);
    R.cone.visible = R.fan.visible = true;
    const w = Math.tan(CFG.sonarHalfAngle) * len;
    R.cone.scale.set(len, w, w); R.fan.scale.setScalar(len);
    (R.cone.material as THREE.MeshBasicMaterial).color.setHex(hot ? CORAL : SKY); (R.fan.material as THREE.MeshBasicMaterial).color.setHex(hot ? CORAL : SKY);
    (R.cone.material as THREE.MeshBasicMaterial).opacity = hot ? 0.34 : 0.1; (R.fan.material as THREE.MeshBasicMaterial).opacity = hot ? 0.5 : 0.2;

    const o = obstaclePos(s);
    this.obstacle.visible = s.obs.p > 0.01;
    this.obstacle.position.set(o.x, 0, o.z); this.obstacle.rotation.y = Math.atan2(-s.obs.nz, s.obs.nx);
    this.obstacle.scale.setScalar(Math.min(1, s.obs.p * 6 + 0.01));

    R.parcels.forEach((g, i) => {
      const p = s.parcels.find((q) => q.station === i + 1);
      g.visible = !!p;
      if (!p) return;
      const lx = i === 0 ? 3.5 : -4.5, bin = this.binPose(p.station), k = p.k;
      // path in the robot's cross-section: [k, y, z, tilt]
      const path = [[0, 12.85, 4.4, 0.35], [0.38, 11.2, 8.6, 0.35], [0.6, 8.6, 11.9, 0.62]];
      const at = (y: number, z: number) => new THREE.Vector3(s.x + f.x * lx + rt.x * z, y, s.z + f.z * lx + rt.z * z);
      let pos: THREE.Vector3, tilt: number, yaw = s.th;
      if (k < 0.6) {
        const j = k < 0.38 ? 0 : 1, a = path[j], b = path[j + 1]; let q = (k - a[0]) / (b[0] - a[0]); if (j === 0) q *= q;
        pos = at(a[1] + (b[1] - a[1]) * q, a[2] + (b[2] - a[2]) * q); tilt = a[3] + (b[3] - a[3]) * q;
      } else {
        const q = (k - 0.6) / 0.4, c = Math.cos(bin.turn), n = -Math.sin(bin.turn), side = lx + 0.5;
        const end = new THREE.Vector3(bin.x + c * side, 2.1, bin.z + n * side);
        pos = at(8.6, 11.9).lerp(end, q); pos.y = 8.6 + (2.1 - 8.6) * q * q; tilt = 0.62 * (1 - q);
        if (k >= 1) yaw = bin.turn;
      }
      g.position.copy(pos); g.rotation.set(0, yaw, 0); g.rotateX(tilt);
    });
  }

  /** The storyboard's own shot list. */
  private director(): string {
    const s = this.sim, c = s.chapter;
    if (c === 0) return 'hero';
    if (c === 1) return s.x < -28 ? 'follow' : s.x < 20 && s.z > 40 ? 'sensor' : 'follow';
    if (c === 2) return 'side';
    if (c === 3 || c === 4) {
      if (s.status === 'UNLOADING' || (s.slot === c - 2 && s.since < 1)) return 'drop';
      return c === 3 ? 'follow' : s.x > 74 ? 'follow' : s.x > -20 ? 'top' : s.x > -80 ? 'sensor' : 'follow';
    }
    return c === 5 ? 'top' : 'chase';
  }

  private moveCamera(dt: number) {
    const cam = this.camera, { w, h } = this.size, clean = !!this.comp;
    const iw = clean ? REC_W : w, ih = clean ? REC_H : h;
    const freeW = clean ? iw : iw - this.inset.right, freeH = clean ? ih : ih - this.inset.bottom - this.inset.top;
    const aspect = freeW / Math.max(1, freeH);
    cam.aspect = iw / ih;
    const base = 17 * (Math.PI / 180), need = aspect < 1.45 ? Math.atan((Math.tan(base) * 1.45) / aspect) : base;
    // keep the framing inside the part of the canvas that no panel covers
    cam.fov = clamp((2 * Math.atan(Math.tan(Math.min(need, 0.62)) * (ih / Math.max(1, freeH))) * 180) / Math.PI, 20, 100);
    if (clean) cam.clearViewOffset(); else cam.setViewOffset(iw, ih, this.inset.right / 2, (this.inset.bottom - this.inset.top) / 2, iw, ih);
    cam.updateProjectionMatrix();

    if (this.cam === 'orbit') { this.controls.enabled = !this.rec || this.mode === 'build'; this.controls.update(dt); this.look.copy(this.controls.target); return; }
    const s = this.sim, f = fwd(s), r = right(s);
    const at = (a: number, y: number, b: number) => new THREE.Vector3(s.x + f.x * a + r.x * b, y, s.z + f.z * a + r.z * b);
    const shot = this.cam === 'auto' ? this.director() : this.cam;
    if (shot !== this.shot) { this.shot = shot; this.cut = true; }
    let p: THREE.Vector3, t: THREE.Vector3, rate = 6;
    if (shot === 'follow') { p = at(-52, 32, 20); t = at(12, 3, 0); }
    else if (shot === 'chase') { p = at(-66, 52, 14); t = at(10, 0, 0); rate = 2.2; }
    else if (shot === 'sensor') { p = at(35, 7.5, 15); t = at(10, 2.6, -0.5); rate = 12; }
    else if (shot === 'side') { p = at(46, 26, 48); t = at(20, 3, 0); }
    else if (shot === 'drop') { p = at(26, 25, 50); t = at(-1, 5, 7); }
    else if (shot === 'hero') { const a = s.t * 0.05; p = at(44 - a * 20, 24, 46 + a * 14); t = at(0, 5, 0); }
    else {
      const tan = Math.tan((cam.fov * Math.PI) / 360) * (freeH / ih);
      const height = Math.max((BOARD.d / 2 + 10) / tan, (BOARD.w / 2 + 10) / (tan * aspect));
      const dx = clean ? 26 : 0, dz = clean ? 7 : 0; // leave room for the clip's status panel and caption
      p = new THREE.Vector3(dx, height, dz + 0.5); t = new THREE.Vector3(dx, 0, dz);
    }
    const k = this.cut ? 1 : 1 - Math.exp(-dt * rate);
    cam.position.lerp(p, k); this.look.lerp(t, k); cam.lookAt(this.look);
    this.cut = false;
  }

  private highlight() {
    const parts = this.robot.parts.filter((p) => p.info === this.selected && p.group.visible);
    this.outline.visible = parts.length > 0;
    if (!parts.length) return;
    const b = new THREE.Box3();
    for (const p of parts) b.union(this.bounds[p.id].clone().translate(p.group.position));
    b.expandByScalar(0.25);
    b.getCenter(this.outline.position); b.getSize(this.outline.scale);
  }

  private ray = new THREE.Raycaster();
  private pick(cx: number, cy: number): string | null {
    const r = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), this.camera);
    let deck: string | null = null;
    for (const hit of this.ray.intersectObjects(this.robot.parts.filter((p) => p.group.visible).map((p) => p.group), true)) {
      let o: THREE.Object3D | null = hit.object;
      while (o && !o.userData.part) o = o.parent;
      const info = o ? this.robot.byId[o.userData.part].info : null;
      // the decks are clear, so a click goes through them to the part you can see behind
      if (info && !info.startsWith('deck')) return info;
      deck ??= info;
    }
    return deck;
  }
  private hoverTick = 0;
  private hover() {
    if (!this.pointer || this.rec || this.hoverTick++ % 4) return;
    const info = this.pick(this.pointer.x, this.pointer.y), r = this.host.getBoundingClientRect();
    this.canvas.style.cursor = info ? 'pointer' : 'grab';
    this.ev.onHover(info ? { info, x: this.pointer.x - r.left, y: this.pointer.y - r.top } : null);
  }

  private tell(force: boolean) {
    const now = performance.now();
    if (!force && now - this.teleAt < 70) return;
    this.teleAt = now;
    const s = this.sim;
    this.ev.onTelemetry({
      status: s.status, ir: [...s.ir], dist: s.dist, dl: s.dl, dr: s.dr, servo: s.servo, queue: [...s.queue], target: s.target, picked: [...s.picked],
      tap: s.tap, chapter: s.chapter, t: s.t, scripted: s.scripted, done: s.done, cmd: s.cmd, blocked: s.blocked, obstacle: s.obs.goal === 1,
      playing: this.playing, recording: this.rec ? (now - this.recStart) / 1000 : 0,
    });
  }

  private resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.size = { w, h };
    if (this.comp) { this.renderer.setPixelRatio(1); this.renderer.setSize(REC_W, REC_H, false); }
    else { this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); this.renderer.setSize(w, h, false); }
  }

  /* ---- Clip recording: 1080p frame with status and captions drawn in ---- */

  enterClipFrame() {
    this.comp = document.createElement('canvas'); this.comp.width = REC_W; this.comp.height = REC_H;
    this.resize();
    return this.comp;
  }
  startRecording() {
    if (this.rec || typeof MediaRecorder === 'undefined') return false;
    const type = ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    if (!type) return false;
    const stream = this.enterClipFrame().captureStream(30), chunks: Blob[] = [];
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 12_000_000 });
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      this.rec = null; this.comp = null; this.controls.enabled = true; this.resize(); this.tell(true);
      this.ev.onClip(new Blob(chunks, { type: type.split(';')[0] }), type.includes('mp4') ? 'mp4' : 'webm');
    };
    if (this.mode === 'demo') { if (this.sim.scripted) this.restart(); this.cam = 'auto'; this.ev.onCam('auto'); }
    this.select(null);
    this.rec = rec; this.recStart = performance.now();
    rec.start(500);
    this.tell(true);
    return true;
  }
  stopRecording() { if (this.rec && this.rec.state !== 'inactive') this.rec.stop(); }

  private compose() {
    const c = this.comp!.getContext('2d')!, W = REC_W, H = REC_H, s = this.sim;
    const font = (w: number, px: number) => { c.font = `${w} ${px}px Barlow, "Helvetica Neue", Arial, sans-serif`; };
    c.drawImage(this.canvas, 0, 0, W, H);
    const g = c.createLinearGradient(0, H - 260, 0, H);
    g.addColorStop(0, 'rgba(18,19,20,0)'); g.addColorStop(1, 'rgba(18,19,20,.88)');
    c.fillStyle = g; c.fillRect(0, H - 260, W, 260);
    c.textBaseline = 'alphabetic'; c.textAlign = 'left';
    const build = this.mode === 'build', st = STEPS[this.stepNow - 1];
    const head = build ? (this.explode > 0.3 ? 'Exploded view' : `Step ${this.stepNow} of 7`) : this.mode === 'manual' ? 'Manual drive' : s.scripted ? CHAPTERS[s.chapter].short : 'Live run';
    const text = build ? (this.explode > 0.3 ? 'Every module, its place on the chassis and its wiring.' : st.title) : this.mode === 'manual' ? 'Driving from the browser with the on-screen pad.' : s.scripted ? CHAPTERS[s.chapter].caption : 'Dispatched from the web app.';
    c.fillStyle = '#ffffff'; font(600, 52); c.fillText(head, 72, H - 104);
    c.fillStyle = '#d9dbdc'; font(500, 34); c.fillText(text, 72, H - 54);
    if (build) return;

    // status panel, a compact copy of the web dashboard
    const x = W - 492, y = 56;
    c.fillStyle = 'rgba(24,25,27,.86)'; c.beginPath(); c.roundRect(x, y, 436, 246, 18); c.fill();
    c.fillStyle = STATUS_COLOR[s.status]; c.beginPath(); c.arc(x + 40, y + 48, 11, 0, 7); c.fill();
    font(600, 32); c.fillText(s.status, x + 66, y + 59);
    s.ir.forEach((b, i) => {
      const cx = x + 58 + i * 80; c.beginPath(); c.arc(cx, y + 112, 17, 0, 7);
      c.fillStyle = b ? '#3ddc8a' : '#45494d'; c.fill(); c.fillStyle = '#c3c6c9'; font(500, 20); c.textAlign = 'center'; c.fillText(`IR${i + 1}`, cx, y + 156);
    });
    c.textAlign = 'left'; c.fillStyle = '#c3c6c9'; font(500, 22);
    c.fillText('Ultrasonic', x + 30, y + 192); c.fillText('Motor PWM  L / R', x + 220, y + 192);
    c.fillStyle = '#ffffff'; font(600, 30);
    c.fillText(s.dist === null ? 'No echo' : `${s.dist.toFixed(0)} cm`, x + 30, y + 226);
    c.fillText(`${Math.round(s.dl)}%  /  ${Math.round(s.dr)}%`, x + 220, y + 226);
  }
}

/* ================================================================== */
/* 5. React UI                                                         */
/* ================================================================== */

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
const PANEL = 'rounded-xl bg-panel/90 ring-1 ring-white/10 backdrop-blur-md';
const MODES: [Mode, string][] = [['build', 'Build mode'], ['demo', 'Demo mode'], ['manual', 'Manual drive']];
const CAMS: [Cam, string][] = [['auto', 'Auto cut'], ['orbit', 'Orbit'], ['follow', 'Follow cam'], ['sensor', 'Sensor close-up'], ['top', 'Top-down track']];
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function Btn({ on, solid, tap, className, ...p }: { on?: boolean; solid?: boolean; tap?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button" aria-pressed={on}
      className={cx(
        'min-h-[44px] rounded-lg px-3.5 text-[15px] font-medium leading-tight transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-40',
        on || solid ? 'bg-paper text-ink hover:bg-white' : 'bg-white/[.07] text-paper hover:bg-white/[.14]',
        tap && 'ring-4 ring-coral', className,
      )}
      {...p}
    />
  );
}

const Heading = ({ children }: { children: React.ReactNode }) => <h2 className="text-[15px] font-semibold text-paper">{children}</h2>;

/** The ESP32-S3 web dashboard, fed by the simulated robot. */
function Dashboard({ tel, mode, eng }: { tel: Telemetry; mode: Mode; eng: Engine }) {
  const busy = tel.status !== 'IDLE';
  const next = tel.target === null ? null : STATIONS[tel.target].name, driving = tel.status === 'MANUAL';
  const where = tel.blocked ? 'Path blocked' : driving ? 'Web app control' : !next ? 'At Home' : tel.status === 'UNLOADING' ? `At ${next}` : `To ${next}`;
  return (
    <section aria-label="Robot dashboard" className={cx(PANEL, 'flex flex-col gap-4 p-4')}>
      <div className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-ink" style={{ background: STATUS_COLOR[tel.status] }} role="status">
        <span className="text-[19px] font-semibold leading-tight">{tel.status}</span>
        <span className="ml-auto text-right text-[14px] font-medium leading-tight">
          {where}
        </span>
      </div>

      <div>
        <Heading>IR line sensors</Heading>
        <div className="mt-2 grid grid-cols-5 gap-1">
          {tel.ir.map((b, i) => (
            <div key={i} className="flex flex-col items-center gap-1.5">
              <span className={cx('h-6 w-6 rounded-full', b ? 'bg-go shadow-[0_0_16px_3px_rgba(61,220,138,.55)]' : 'bg-white/[.13]')} aria-label={b ? 'black' : 'white'} />
              <span className="text-[13px] text-mute">IR{i + 1}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <Heading>Ultrasonic</Heading>
          <p className={cx('mt-0.5 text-[26px] font-semibold tabular-nums leading-tight', tel.dist !== null && tel.dist < CFG.resumeAt && 'text-coral')}>
            {tel.dist === null ? 'No echo' : `${tel.dist.toFixed(0)} cm`}
          </p>
        </div>
        <div>
          <Heading>Hatch servo</Heading>
          <p className="mt-0.5 text-[26px] font-semibold tabular-nums leading-tight">{Math.round(tel.servo)}°</p>
        </div>
      </div>

      <div>
        <Heading>Motor PWM, capped at 70%</Heading>
        {([['Left', tel.dl], ['Right', tel.dr]] as [string, number][]).map(([n, v]) => (
          <div key={n} className="mt-2 grid grid-cols-[42px_1fr_44px] items-center gap-2 text-[14px]">
            <span className="text-mute">{n}</span>
            <span className="relative h-2.5 overflow-hidden rounded-full bg-white/[.12]">
              <span className={cx('absolute inset-y-0 left-0 rounded-full', v < 0 ? 'bg-sky' : 'bg-wheel')} style={{ width: `${(Math.abs(v) / CFG.pwmCap) * 100}%` }} />
            </span>
            <span className="text-right font-medium tabular-nums">{Math.round(v)}%</span>
          </div>
        ))}
      </div>

      {mode === 'demo' && !driving ? (
        <div>
          <Heading>Dispatch</Heading>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {[1, 2].map((n) => {
              const at = tel.picked.indexOf(n);
              return <Btn key={n} id={`pick-${n}`} on={at >= 0} tap={tel.tap === `pick${n}`} disabled={busy && !tel.scripted} onClick={() => eng.togglePick(n)}>{STATIONS[n].name}{at >= 0 && tel.picked.length > 1 ? `, stop ${at + 1}` : ''}</Btn>;
            })}
            <Btn id="send" solid tap={tel.tap === 'send'} disabled={busy || !tel.picked.length} onClick={() => eng.dispatch()}>Send robot</Btn>
            <Btn id="obstacle" on={tel.obstacle} onClick={() => eng.toggleObstacle()}>{tel.obstacle ? 'Clear obstacle' : 'Drop obstacle'}</Btn>
          </div>
          {tel.scripted && <p className="mt-2 text-[14px] leading-snug text-mute">Press a station or drop the obstacle to leave the storyboard and run it yourself.</p>}
        </div>
      ) : <Pad tel={tel} eng={eng} own={mode === 'manual'} />}
    </section>
  );
}

function Pad({ tel, eng, own }: { tel: Telemetry; eng: Engine; own: boolean }) {
  const key = (c: Cmd, name: string, d: string, pos: string) => (
    <button
      type="button" aria-label={name} title={name} style={{ gridArea: pos }}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); eng.drive(c); }}
      onPointerUp={() => eng.drive('S')} onPointerCancel={() => eng.drive('S')} onLostPointerCapture={() => eng.drive('S')}
      onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); eng.drive(c); } }}
      onKeyUp={(e) => { if (e.key === 'Enter' || e.key === ' ') eng.drive('S'); }}
      onContextMenu={(e) => e.preventDefault()}
      className={cx('flex h-[60px] touch-none select-none items-center justify-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-white',
        c === 'S' ? 'bg-coral text-ink' : tel.cmd === c ? 'bg-paper text-ink' : 'bg-white/[.1] text-paper hover:bg-white/[.17]')}
    >
      {c === 'S' ? <span className="text-[16px] font-semibold">Stop</span>
        : <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>}
    </button>
  );
  return (
    <div>
      <Heading>Drive</Heading>
      <div className="mt-2 grid grid-cols-3 gap-2" style={{ gridTemplateAreas: '". f ." "l s r" ". b ."' }}>
        {key('F', 'Forward', 'M12 19V5M5 12l7-7 7 7', 'f')}
        {key('L', 'Left', 'M19 12H5M12 5l-7 7 7 7', 'l')}
        {key('S', 'Stop', '', 's')}
        {key('R', 'Right', 'M5 12h14M12 5l7 7-7 7', 'r')}
        {key('B', 'Back', 'M12 5v14M5 12l7 7 7-7', 'b')}
      </div>
      {own && <><p className="mt-3 text-[14px] leading-snug text-mute">Hold a button, or use the arrow keys or WASD. Let go to stop.</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Btn id="park" onClick={() => eng.parkHome()}>Return to Home</Btn>
        <Btn id="obstacle-m" on={tel.obstacle} onClick={() => eng.toggleObstacle()}>{tel.obstacle ? 'Clear obstacle' : 'Drop obstacle'}</Btn>
      </div></>}
    </div>
  );
}

function Inspector({ info, step, eng, onPick }: { info: string | null; step: number; eng: Engine; onPick: (i: string | null) => void }) {
  if (!info) {
    const st = STEPS[step - 1];
    return (
      <section className={cx(PANEL, 'flex flex-col gap-3 p-4')} aria-label="Build step">
        <div>
          <p className="text-[14px] font-medium text-mute">Step {step} of 7</p>
          <h2 className="mt-0.5 text-[21px] font-semibold leading-tight">{st.title}</h2>
        </div>
        <p className="text-[16px] leading-relaxed text-paper/90">{st.text}</p>
        <p className="rounded-lg bg-white/[.07] p-3 text-[15px] leading-snug"><span className="font-semibold">Check before moving on: </span>{st.check}</p>
        <div className="flex flex-col gap-1.5">
          <p className="text-[14px] text-mute">Parts in this step. Pick one here or click it in the model.</p>
          {Object.entries(PARTS).filter(([, p]) => p.step === step).map(([id, p]) => (
            <Btn key={id} className="text-left" onClick={() => onPick(id)}>{p.name}</Btn>
          ))}
        </div>
      </section>
    );
  }
  const p = PARTS[info];
  return (
    <section className={cx(PANEL, 'flex flex-col gap-3 p-4')} aria-label="Component details">
      <div className="flex items-start gap-2">
        <div>
          <p className="text-[14px] font-medium text-mute">Fitted in step {p.step}</p>
          <h2 className="mt-0.5 text-[21px] font-semibold leading-tight">{p.name}</h2>
        </div>
        <Btn className="ml-auto !px-0 w-11 shrink-0 text-[20px]" aria-label="Close details" onClick={() => onPick(null)}>×</Btn>
      </div>
      <p className="text-[16px] leading-relaxed text-paper/90">{p.role}</p>
      <dl className="text-[15px]">
        <div className="border-t border-white/10 py-2"><dt className="text-[14px] text-mute">Supply</dt><dd className="font-semibold">{p.rail}</dd></div>
        {p.pins.map(([a, b]) => (
          <div key={a} className="grid grid-cols-[1fr_1.15fr] gap-3 border-t border-white/10 py-2"><dt className="text-mute">{a}</dt><dd className="font-semibold">{b}</dd></div>
        ))}
      </dl>
      {p.note && <p className="rounded-lg bg-white/[.07] p-3 text-[15px] leading-snug">{p.note}</p>}
      {(info === 'servo' || info === 'tray') && <Btn solid onClick={() => eng.testHatch()}>Test both hatches</Btn>}
    </section>
  );
}

function BuildBar({ step, explode, wires, rails, running, onStep, onExplode, onWires, onRail, onRun }: {
  step: number; explode: number; wires: boolean; rails: Set<Rail>; running: boolean;
  onStep: (n: number) => void; onExplode: (v: number) => void; onWires: () => void; onRail: (r: Rail) => void; onRun: () => void;
}) {
  return (
    <section aria-label="Build controls" className={cx(PANEL, 'flex flex-col gap-3 p-3')}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Btn id="run-build" solid onClick={onRun} className="shrink-0">{running ? 'Pause' : 'Play assembly'}</Btn>
        <label className="flex min-w-[220px] flex-1 items-center gap-3 text-[15px]" htmlFor="explode">
          <span className="shrink-0">Exploded view</span>
          <input id="explode" type="range" min={0} max={100} value={explode} onChange={(e) => onExplode(+e.target.value)} className="h-11 min-w-0 flex-1" />
          <span className="w-11 shrink-0 text-right font-semibold tabular-nums">{explode}%</span>
        </label>
      </div>
      <ol className="grid grid-cols-4 gap-1.5 wide:grid-cols-7">
        {STEPS.map((s, i) => (
          <li key={s.short}><Btn id={`step-${i + 1}`} on={step === i + 1} className={cx('w-full !px-1.5 !text-[14px]', step > i + 1 && '!bg-white/[.2]')} onClick={() => onStep(i + 1)}>{i + 1} {s.short}</Btn></li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-1.5">
        <Btn id="wires" on={wires} onClick={onWires}>Wiring {wires ? 'on' : 'off'}</Btn>
        {(Object.keys(RAILS) as Rail[]).map((r) => (
          <button key={r} type="button" aria-pressed={wires && rails.has(r)} disabled={!wires} onClick={() => onRail(r)}
            className={cx('flex min-h-[44px] items-center gap-2 rounded-lg px-2.5 text-[14px] hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white', (!wires || !rails.has(r)) && 'opacity-40')}>
            <span className="h-1.5 w-6 rounded-full" style={{ background: r === 'vm' ? 'repeating-linear-gradient(90deg,#ff7a2a 0 6px,#c4200f 6px 10px)' : RAILS[r].color }} />{RAILS[r].name}
          </button>
        ))}
      </div>
    </section>
  );
}

function DemoBar({ tel, cam, eng }: { tel: Telemetry; cam: Cam; eng: Engine }) {
  const cur = tel.scripted ? STORY.starts.reduce((a, s, i) => (tel.t >= s.t ? i : a), 0) : -1;
  return (
    <section aria-label="Demo controls" className={cx(PANEL, 'flex flex-col gap-3 p-3')}>
      <p className="px-1 text-[17px] font-medium leading-snug" aria-live="polite">
        {tel.scripted ? CHAPTERS[tel.chapter].caption : tel.status === 'IDLE' ? 'Live run. Pick one or two stations, then send the robot.' : 'Live run. Drop an obstacle in its path at any time.'}
      </p>
      {tel.scripted ? (
        <div className="flex items-center gap-3">
          <Btn id="play" solid className="w-[84px] shrink-0" onClick={() => eng.play(!tel.playing)}>{tel.playing ? 'Pause' : tel.done ? 'Replay' : 'Play'}</Btn>
          <input id="seek" aria-label="Storyboard position" type="range" min={0} max={STORY.length} step={0.1} value={Math.min(tel.t, STORY.length)} onChange={(e) => eng.seek(+e.target.value)} className="h-11 min-w-0 flex-1" />
          <span className="shrink-0 text-[14px] tabular-nums text-mute">{clock(tel.t)} / {clock(STORY.length)}</span>
        </div>
      ) : <Btn id="story" className="self-start" onClick={() => { eng.restart(); eng.setCam('auto'); }}>Back to the storyboard</Btn>}
      {tel.scripted && (
        <ol className="flex flex-wrap gap-1.5">
          {STORY.starts.map((s, i) => (STORY.starts.findIndex((q) => q.chapter === s.chapter) === i) && (
            <li key={i}><Btn on={cur === i || (cur >= 0 && STORY.starts[cur].chapter === s.chapter)} className="!text-[14px] !px-3" onClick={() => { eng.seek(s.t); eng.play(true); }}>{CHAPTERS[s.chapter].short}</Btn></li>
          ))}
        </ol>
      )}
      <CamRow cam={cam} eng={eng} auto={tel.scripted} />
    </section>
  );
}
function CamRow({ cam, eng, auto }: { cam: Cam; eng: Engine; auto: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Camera">
      <span className="px-1 text-[14px] text-mute">Camera</span>
      {CAMS.filter(([c]) => auto || c !== 'auto').map(([c, n]) => <Btn key={c} id={`cam-${c}`} on={cam === c} className="!px-3 !text-[14px]" onClick={() => eng.setCam(c)}>{n}</Btn>)}
    </div>
  );
}

/** Saves through Claude's download prompt inside an artifact, or a normal download elsewhere. */
async function saveClip(blob: Blob, filename: string): Promise<string> {
  const claude = (window as any).claude;
  if (claude?.use) {
    const dl = await claude.use('downloads');
    if (!dl) return 'Saving is not available in this view. Open the page on claude.ai and record again.';
    try { await dl.save({ filename, data: blob }); return 'Clip saved.'; }
    catch (e: any) { return e?.code === 'declined' ? 'Not saved. Press Save clip to try again.' : 'The clip could not be saved here. Try again in a desktop browser.'; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  return 'Clip sent to your downloads.';
}

function ClipDialog({ clip, onClose }: { clip: { blob: Blob; ext: string }; onClose: () => void }) {
  const url = useMemo(() => URL.createObjectURL(clip.blob), [clip]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Your clip" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="flex w-full max-w-3xl flex-col gap-3 rounded-xl bg-panel p-4 ring-1 ring-white/10">
        <h2 className="text-[21px] font-semibold">Your clip is ready</h2>
        <video src={url} controls playsInline className="aspect-video w-full rounded-lg bg-black" />
        <div className="flex flex-wrap items-center gap-2">
          <Btn autoFocus solid disabled={busy} onClick={async () => { setBusy(true); setMsg(await saveClip(clip.blob, `delivery-robot-demo.${clip.ext}`)); setBusy(false); }}>Save clip</Btn>
          <Btn onClick={onClose}>Close</Btn>
          <span className="text-[14px] text-mute" role="status">{msg || `${clip.ext.toUpperCase()}, ${(clip.blob.size / 1e6).toFixed(1)} MB, 1080p`}</span>
        </div>
      </div>
    </div>
  );
}

function App() {
  const root = useRef<HTMLDivElement>(null), host = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const side = useRef<HTMLDivElement>(null), bar = useRef<HTMLDivElement>(null);
  const [eng, setEng] = useState<Engine | null>(null);
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState<Mode>('build');
  const [cam, setCam] = useState<Cam>('orbit');
  const [tel, setTel] = useState<Telemetry | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [hover, setHover] = useState<{ info: string; x: number; y: number } | null>(null);
  const [step, setStep] = useState(7);
  const [explode, setExplode] = useState(0);
  const [wires, setWires] = useState(true);
  const [rails, setRails] = useState<Set<Rail>>(new Set(Object.keys(RAILS) as Rail[]));
  const [running, setRunning] = useState(false);
  const [clean, setClean] = useState(false);
  const [clip, setClip] = useState<{ blob: Blob; ext: string } | null>(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let e: Engine;
    try {
      e = new Engine(canvas.current!, host.current!, { onTelemetry: setTel, onSelect: setInfo, onHover: setHover, onCam: setCam, onClip: (blob, ext) => setClip({ blob, ext }) });
    } catch (err) { console.error(err); setFailed(true); return; }
    e.start(); setEng(e);
    (window as any).robotDemo = e; // lets a script step the scene frame by frame to render a video
    return () => e.dispose();
  }, []);

  const change = (m: Mode, push = true) => {
    if (!eng) return;
    eng.stopRecording(); eng.select(null); setRunning(false); setExplode(0); setMode(m); eng.setMode(m);
    if (m === 'demo' && reduced()) eng.play(false);
    if (push) try { history.replaceState(null, '', `#${m}`); } catch { /* the page still works without a shareable hash */ }
  };
  useEffect(() => {
    if (!eng) return;
    const go = () => { const h = location.hash.slice(1); if (MODES.some(([m]) => m === h)) change(h as Mode, false); };
    go(); addEventListener('hashchange', go);
    return () => removeEventListener('hashchange', go);
  }, [eng]);

  const goStep = (n: number) => { setStep(n); eng!.setStep(n); eng!.select(null); };
  const setEx = (v: number) => { setExplode(v); eng!.explodeGoal = v / 100; };
  // Play assembly: walk through the seven steps
  useEffect(() => {
    if (!running) return;
    if (step >= 7) { setRunning(false); return; }
    const t = setTimeout(() => goStep(step + 1), 2600);
    return () => clearTimeout(t);
  }, [running, step]);
  const run = () => {
    if (running) return setRunning(false);
    setEx(0);
    if (step >= 7) { eng!.setStep(0, true); goStep(1); }
    setRunning(true);
  };

  useEffect(() => { if (eng) { eng.wiresOn = wires; eng.rails = rails; } }, [eng, wires, rails]);

  // Tell the 3D view how much of the canvas the panels cover
  useEffect(() => {
    if (!eng) return;
    const measure = () => {
      const over = matchMedia('(min-width: 900px)').matches && !clean;
      eng.inset = over ? { right: (side.current?.offsetWidth ?? 0) + 16, bottom: (bar.current?.offsetHeight ?? 0) + 16, top: 64 } : { right: 0, bottom: 0, top: 0 };
    };
    const layoutObserver = new ResizeObserver(measure);
    for (const el of [root.current, side.current, bar.current]) if (el) layoutObserver.observe(el);
    measure();
    return () => layoutObserver.disconnect();
  }, [eng, clean, mode]);

  useEffect(() => {
    if (!eng) return;
    const map: Record<string, Cmd> = { ArrowUp: 'F', w: 'F', ArrowDown: 'B', s: 'B', ArrowLeft: 'L', a: 'L', ArrowRight: 'R', d: 'R' };
    const of = (e: KeyboardEvent) => map[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    const typing = (e: KeyboardEvent) => (e.target as HTMLElement)?.tagName === 'INPUT';
    const dn = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setClean(false); eng.select(null); }
      if (mode === 'manual' && of(e) && !typing(e) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); if (!e.repeat) eng.drive(of(e)); }
      if (mode === 'demo' && e.key === ' ' && ['BODY', 'DIV', 'CANVAS'].includes((e.target as HTMLElement).tagName)) { e.preventDefault(); eng.play(!eng.playing); }
    };
    const up = (e: KeyboardEvent) => { if (mode === 'manual' && of(e) === eng.sim.cmd) eng.drive('S'); };
    const blur = () => eng.drive('S');
    const fs = () => { if (!document.fullscreenElement) setClean(false); };
    addEventListener('keydown', dn); addEventListener('keyup', up); addEventListener('blur', blur); document.addEventListener('fullscreenchange', fs);
    return () => { removeEventListener('keydown', dn); removeEventListener('keyup', up); removeEventListener('blur', blur); document.removeEventListener('fullscreenchange', fs); };
  }, [eng, mode]);

  const present = () => {
    if (clean) { setClean(false); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); return; }
    setClean(true); root.current?.requestFullscreen?.().catch(() => { /* not allowed here: the clean view still fills the page */ });
  };
  const record = () => {
    if (!eng) return;
    if (tel?.recording) return eng.stopRecording();
    setNotice('');
    if (!eng.startRecording()) setNotice('This browser cannot record video. Use Clean view with a screen recorder.');
  };

  const recording = !!tel?.recording, ready = eng && tel;
  return (
    <div ref={root} className="relative flex h-full flex-col overflow-hidden bg-studio text-paper">
      {!clean && (
        <header className="z-10 flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 wide:absolute wide:inset-x-0 wide:top-0 wide:bg-studio/85 wide:backdrop-blur-md">
          <div className="mr-auto">
            <h1 className="text-[19px] font-semibold leading-tight">Autonomous delivery robot</h1>
            <p className="text-[14px] leading-tight text-mute">COE 381 Project C2, Group 15</p>
          </div>
          <nav className="flex gap-1.5" aria-label="Mode">
            {MODES.map(([m, n]) => <Btn key={m} id={`mode-${m}`} on={mode === m} tap={tel?.tap === m} onClick={() => change(m)}>{n}</Btn>)}
          </nav>
          <div className="flex items-center gap-1.5">
            <Btn id="record" className={cx('flex items-center gap-2', recording && '!bg-coral !text-ink')} onClick={record}>
              <span className={cx('h-3 w-3', recording ? 'bg-ink' : 'rounded-full bg-coral')} />{recording ? `Stop ${clock(tel!.recording)}` : 'Record demo clip'}
            </Btn>
            <Btn id="clean" onClick={present}>Clean view</Btn>
            {React.createElement('claude-share')}
          </div>
        </header>
      )}

      <div ref={host} className={cx('relative wide:absolute wide:inset-0', clean ? 'flex-1' : 'h-[44%] shrink-0 wide:h-auto')}>
        <canvas ref={canvas} className="block h-full w-full touch-none object-cover" aria-label="3D model of the delivery robot. Drag to rotate, scroll to zoom, right-drag to pan." />
        {hover && !recording && (
          <div className="pointer-events-none absolute z-10 whitespace-nowrap rounded-md bg-paper px-2.5 py-1 text-[14px] font-medium text-ink"
            style={{ left: Math.min(hover.x + 14, (host.current?.clientWidth ?? 999) - 240), top: hover.y + 16 }}>{PARTS[hover.info].name}</div>
        )}
        {failed && <p className="absolute inset-0 grid place-items-center p-8 text-center text-[17px]">This page needs WebGL. Turn on hardware acceleration in your browser settings, or open it in Chrome or Edge.</p>}
      </div>

      {ready && !clean && (
        <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 wide:pointer-events-none wide:absolute wide:inset-x-0 wide:bottom-0 wide:top-[60px] wide:block wide:overflow-visible">
          <div ref={bar} className="wide:pointer-events-auto wide:absolute wide:bottom-3 wide:left-3 wide:right-[360px]">
            {mode === 'build' ? (
              <BuildBar step={step} explode={explode} wires={wires} rails={rails} running={running} onStep={(n) => { setRunning(false); goStep(n); }} onExplode={setEx} onWires={() => setWires(!wires)} onRun={run}
                onRail={(r) => { const n = new Set(rails); n.has(r) ? n.delete(r) : n.add(r); setRails(n); }} />
            ) : mode === 'demo' ? <DemoBar tel={tel} cam={cam} eng={eng} />
              : <section className={cx(PANEL, 'p-3')}><CamRow cam={cam} eng={eng} auto={false} /></section>}
          </div>
          <div ref={side} className="wide:pointer-events-auto wide:absolute wide:right-3 wide:top-4 wide:max-h-[calc(100%-28px)] wide:w-[336px] wide:overflow-y-auto wide:rounded-xl">
            {mode === 'build' ? <Inspector info={info} step={step} eng={eng} onPick={(i) => eng.select(i)} />
              : info ? <Inspector info={info} step={7} eng={eng} onPick={(i) => eng.select(i)} />
                : <Dashboard tel={tel} mode={mode} eng={eng} />}
          </div>
        </main>
      )}

      {clean && ready && (
        <>
          {mode !== 'build' && (
            <div className="pointer-events-none absolute left-4 top-4 z-10 flex items-center gap-3 rounded-lg px-4 py-2 text-[17px] font-semibold text-ink" style={{ background: STATUS_COLOR[tel.status] }}>{tel.status}</div>
          )}
          <Btn className="absolute right-4 top-4 z-10 opacity-40 hover:opacity-100 focus:opacity-100" onClick={present}>Exit clean view</Btn>
          {(mode === 'build' || (mode === 'demo' && tel.scripted)) && <p className="pointer-events-none absolute bottom-6 left-1/2 z-10 w-max max-w-[92%] -translate-x-1/2 rounded-lg bg-studio/85 px-5 py-2.5 text-center text-[20px] font-medium">
            {mode === 'build' ? `Step ${step} of 7: ${STEPS[step - 1].title}` : mode === 'demo' && tel.scripted ? CHAPTERS[tel.chapter].caption : ''}
          </p>}
        </>
      )}
      {notice && <div role="alert" className="absolute left-1/2 top-20 z-20 flex -translate-x-1/2 items-center gap-3 rounded-lg bg-coral px-4 py-2 text-[15px] font-medium text-ink">{notice}<button type="button" className="min-h-[44px] underline" onClick={() => setNotice('')}>Close</button></div>}
      {clip && <ClipDialog clip={clip} onClose={() => setClip(null)} />}
    </div>
  );
}

const mount = document.getElementById('root')!;
mount.textContent = '';
createRoot(mount).render(<App />);
