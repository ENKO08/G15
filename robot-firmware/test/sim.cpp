// Drives the real RobotLogic.cpp around the track from the 3D demo.
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>
#include "../DeliveryRobot/RobotLogic.h"
using std::vector;
struct P { double x, z, tx, tz; };
static vector<P> track; static double stX[3], stZ[3], stTx[3], stTz[3];
static int failures = 0;
#define CHECK(c, ...) do { if (!(c)) { failures++; printf("  FAIL %s:%d %s ", __func__, __LINE__, #c); printf(__VA_ARGS__); puts(""); } } while (0)

static int nearest(double x, double z, double* d = nullptr) {
  // A coarse grid gives the neighbourhood, then only the points near it are searched.
  static vector<int> grid; const int W = 340, H = 240, n = track.size();
  if (grid.empty()) for (int gz = 0; gz < H; gz++) for (int gx = 0; gx < W; gx++) { int g = 0; double gd = 1e18;
    for (int i = 0; i < n; i++) { double q = hypot(track[i].x-(gx-170), track[i].z-(gz-120)); if (q < gd) gd = q, g = i; } grid.push_back(g); }
  int gx = fmin(W-1, fmax(0, round(x+170))), gz = fmin(H-1, fmax(0, round(z+120))), mid = grid[gz*W+gx];
  int b = mid; double bd = 1e18;
  for (int k = -6; k <= 6; k++) { int i = (mid+k+n)%n; double q = hypot(track[i].x - x, track[i].z - z); if (q < bd) bd = q, b = i; }
  if (d) { auto& p = track[b]; double al = (x - p.x) * p.tx + (z - p.z) * p.tz;
    *d = fabs(al) < 1.2 ? fabs((x - p.x) * p.tz - (z - p.z) * p.tx) : bd; }
  return b;
}
static void buildTrack() {
  double c[8][3] = {{-95,48,26},{95,48,26},{95,-48,26},{38,-48,22},{8,-12,22},{-30,-12,22},{-55,-48,22},{-95,-48,26}};
  vector<P> r; double px = 0, pz = 0, fx = 0, fz = 0;
  auto line = [&](double ax, double az, double bx, double bz) { int k = fmax(1, round(hypot(bx-ax, bz-az))); for (int i = 0; i < k; i++) r.push_back({ax+(bx-ax)*i/k, az+(bz-az)*i/k, 0, 0}); };
  for (int i = 0; i < 8; i++) {
    double *a = c[(i+7)%8], *b = c[i], *e = c[(i+1)%8], l1 = hypot(b[0]-a[0], b[1]-a[1]), l2 = hypot(e[0]-b[0], e[1]-b[1]);
    double d1x=(b[0]-a[0])/l1, d1z=(b[1]-a[1])/l1, d2x=(e[0]-b[0])/l2, d2z=(e[1]-b[1])/l2;
    double t = atan2(d1x*d2z-d1z*d2x, d1x*d2x+d1z*d2z), R = b[2], T = R*tan(fabs(t)/2), sd = t > 0 ? 1 : -1;
    double sx=b[0]-d1x*T, sz=b[1]-d1z*T;
    if (i) line(px, pz, sx, sz); else fx = sx, fz = sz;
    double cx=sx-d1z*R*sd, cz=sz+d1x*R*sd, a0=atan2(sz-cz, sx-cx); int k = fmax(6, round(fabs(t)*R));
    for (int j = 0; j < k; j++) r.push_back({cx+cos(a0+t*j/k)*R, cz+sin(a0+t*j/k)*R, 0, 0});
    px=b[0]+d2x*T; pz=b[1]+d2z*T;
  }
  line(px, pz, fx, fz);
  for (size_t i = 0; i < r.size(); i++) { auto& q = r[(i+1)%r.size()]; double l = hypot(q.x-r[i].x, q.z-r[i].z); r[i].tx=(q.x-r[i].x)/l; r[i].tz=(q.z-r[i].z)/l; }
  track = r;
  double s[3][2] = {{-50,48},{95,-8},{-95,8}};
  for (int i = 0; i < 3; i++) { auto& p = track[nearest(s[i][0], s[i][1])]; stX[i]=p.x; stZ[i]=p.z; stTx[i]=p.tx; stTz[i]=p.tz; }
}
struct World {
  Robot robot; Outputs out; uint32_t ms = 1000; double x, z, th, vl = 0, vr = 0, maxOff = 0, minGap = 999;
  double gain = 0.9, bias = 1, noise = 0; bool lifted = false, sonarOk = true, tape = true; int box = -1; float cm = -1;
  float lastCm[3] = {-1,-1,-1}; double servoMin = 90, servoMax = 90, unloadDrift = 0; vector<int> stops; Status prev = Status::Idle; double maxDuty = 0;
  World(int st = 0, double back = 11) { x = stX[st]-stTx[st]*back; z = stZ[st]-stTz[st]*back; th = atan2(-stTz[st], stTx[st]); }
  bool black(double px, double pz) {
    for (int i = 0; i < 3; i++) { double dx=px-stX[i], dz=pz-stZ[i]; if (fabs(dx*stTx[i]+dz*stTz[i])<1 && fabs(-dx*stTz[i]+dz*stTx[i])<7) return true; }
    double d; nearest(px, pz, &d); return d < 1;
  }
  void step() {
    ms += 5; double fx=cos(th), fz=-sin(th), rx=sin(th), rz=cos(th); Inputs in; in.ms = ms; in.sonarOk = sonarOk;
    for (int i = 0; i < 5; i++) { double o=(i-2)*1.6; bool b = lifted || (tape && black(x+fx*13+rx*o, z+fz*13+rz*o)); if (noise && rand() < noise*RAND_MAX) b = !b; in.black[i] = b; }
    if (ms % 60 == 0) { float g = -1; if (box >= 0) { double dx=track[box].x-(x+fx*14.2), dz=track[box].z-(z+fz*14.2), d=hypot(dx,dz)-5; double an=atan2(dx*rx+dz*rz, dx*fx+dz*fz); if (fabs(an) < 0.26+atan2(5,d+5) && d < 200) g = fmax(d, 0); }
      lastCm[0]=lastCm[1]; lastCm[1]=lastCm[2]; lastCm[2]=g; if (box >= 0 && g >= 0) minGap = fmin(minGap, g);
      auto v=[](float q){return q<0?999:q;}; float a=v(lastCm[0]),b=v(lastCm[1]),c=v(lastCm[2]); float m=fmin(c,fmax(fmin(a,b),fmin(fmax(a,b),c))); cm = m==999?-1:m; }
    in.distanceCm = cm; out = robot.update(in);
    maxDuty = fmax(maxDuty, fmax(fabs(out.left), fabs(out.right)));
    double k = 1-exp(-0.005/0.07); vl += (out.left*gain*bias-vl)*k; vr += (out.right*gain-vr)*k;
    double v=(vl+vr)/2; th += (vr-vl)/17*0.005; x += cos(th)*v*0.005; z -= sin(th)*v*0.005;
    servoMin=fmin(servoMin,out.servo); servoMax=fmax(servoMax,out.servo);
    if (robot.status()==Status::EnRoute) { double d; nearest(x+fx*13, z+fz*13, &d); maxOff=fmax(maxOff,d); }
    if (robot.status()==Status::Unloading && prev!=Status::Unloading) { int near=-1; for (int i=0;i<3;i++) if (hypot(x+fx*13-stX[i], z+fz*13-stZ[i])<5) near=i; stops.push_back(near); }
    if (out.servo < 89 || out.servo > 91) CHECK(out.left==0 && out.right==0, "moving with hatch open");
    prev = robot.status();
  }
  bool until(Status s, double sec) { for (int i=0;i<sec*200;i++) { step(); if (robot.status()==s) return true; } return false; }
  void run(double sec) { for (int i=0;i<sec*200;i++) step(); }
};
static void mission() {
  World w; w.run(0.5); CHECK(w.robot.addStop(1), ""); CHECK(w.robot.addStop(2), ""); CHECK(!w.robot.addStop(2), "duplicate");
  CHECK(w.until(Status::Unloading, 40), ""); CHECK(w.robot.target()==1, "");
  CHECK(w.until(Status::EnRoute, 10), ""); CHECK(w.until(Status::Unloading, 60), "");
  CHECK(w.until(Status::Idle, 60), ""); w.run(1);
  CHECK((w.stops==vector<int>{1,2}), ""); CHECK(w.robot.positionKnown() && w.robot.lastStation()==0, "");
  CHECK(hypot(w.x+cos(w.th)*13-stX[0], w.z-sin(w.th)*13-stZ[0]) < 5, "stops at Home");
  CHECK(w.servoMin < 1, ""); CHECK(HATCH_MODE==HATCH_DOUBLE ? w.servoMax>179 : w.servoMax<=90, "%f", w.servoMax);
  CHECK(w.maxDuty<=DUTY_CAP, ""); printf("  A then B then Home in %.0f s, front of robot at most %.1f cm off centre\n", (w.ms-1500)/1000.0, w.maxOff);
}
static void obstacle() {
  // The sonar looks straight ahead, so a box round a bend is seen late. Straights and bends are judged apart.
  double worst[2] = {999, 999}; int places[2] = {0, 0}, missed = 0, n = track.size();
  for (int ahead = 20; ahead < n - 60; ahead += 4) {
    World w; w.run(0.1); w.robot.addStop(2); w.box = (nearest(w.x, w.z)+30+ahead)%n;
    const P &p = track[w.box], &q = track[(w.box+n-45)%n]; const int bend = p.tx*q.tx+p.tz*q.tz < 0.98;
    const bool seen = w.until(Status::Obstacle, 90); places[bend]++; w.run(2);
    if (bend && (!seen || w.minGap < 2 || w.robot.status()!=Status::Obstacle)) { missed++; continue; }
    CHECK(seen, "never saw box %d", ahead); worst[bend] = fmin(worst[bend], w.minGap);
    CHECK(fabs(w.vl) < 0.1 && w.robot.status()==Status::Obstacle, "still moving, box %d", ahead); w.box = -1;
    int guard=0; while (w.robot.status()!=Status::Idle && guard++<200*150) w.step();
    CHECK(w.robot.positionKnown() && (w.stops==vector<int>{2}), "ahead=%d msg=%s", ahead, w.robot.message());
  }
  CHECK(worst[0] > 8, "%f", worst[0]);
  printf("  straights: %d places, closest stop %.1f cm\n  bends:     %d places, closest stop %.1f cm, %d not stopped in time\n", places[0], worst[0], places[1], worst[1], missed);
}
static void manyLaps() {
  World w; for (int i=0;i<10;i++) { CHECK(w.robot.addStop(i%2?2:1), ""); w.until(Status::EnRoute, 1); CHECK(w.until(Status::Idle, 150), ""); CHECK(w.robot.positionKnown(), "%s", w.robot.message()); }
  CHECK((w.stops==vector<int>{1,2,1,2,1,2,1,2,1,2}), "");
}
static void addWhileMoving() {
  World w; w.robot.addStop(2); w.run(1); CHECK(w.robot.addStop(1), ""); CHECK(w.robot.queued()==3 && w.robot.queueAt(2)==0, "");
  int g=0; while (w.robot.status()!=Status::Idle && g++<60000) w.step(); CHECK((w.stops==vector<int>{2,1}), "");
  for (int i=0;i<QUEUE_MAX;i++) { CHECK(w.robot.addStop(1+i%2), ""); } CHECK(!w.robot.addStop(1), "full"); CHECK(w.robot.queued()==QUEUE_MAX+1, "");
}
static void startOnHomeLine() { World w(0, 13); w.run(0.2); w.robot.addStop(1); CHECK(w.until(Status::Unloading, 40), ""); CHECK(w.stops[0]==1, ""); }
static void manual() {
  World w; w.run(0.1); w.robot.setManual(true); CHECK(!w.robot.addStop(1), "");
  for (int i=0;i<200;i++) { if (i%20==0) w.robot.drive('F'); w.step(); } CHECK(w.out.left==DUTY_MANUAL, "");
  w.run(0.5); CHECK(w.out.left==0, "must stop when the phone goes quiet");
  w.robot.drive('L'); w.run(0.2); CHECK(w.out.left<0 && w.out.right>0, "");
  w.box = nearest(w.x+cos(w.th)*24, w.z-sin(w.th)*24); w.cm = 10; for (auto& q : w.lastCm) q = 10; w.robot.drive('F'); w.step(); CHECK(w.out.left==0, "blocked");
  w.robot.setManual(false); w.step(); CHECK(!w.robot.addStop(1), "position unknown"); CHECK(w.robot.setPosition(0), ""); CHECK(w.robot.addStop(1), "");
}
static void faults() {
  { World w; w.robot.addStop(2); w.run(2); w.lifted=true; w.run(1.5); CHECK(w.robot.status()==Status::Idle && !w.robot.positionKnown() && w.out.left==0, "lifted"); }
  { World w; w.robot.addStop(1); w.run(1); w.tape=false; w.run(1.7); CHECK(w.robot.status()==Status::Idle && !w.robot.positionKnown() && w.out.left==0, "line lost"); }
  { World w; w.robot.addStop(1); w.run(1); w.sonarOk=false; w.run(0.1); CHECK(w.robot.status()==Status::Obstacle && w.out.left==0, ""); w.sonarOk=true; CHECK(w.until(Status::EnRoute, 2), ""); }
  { World w; w.robot.addStop(1); w.run(1); w.robot.stop(); w.step(); CHECK(w.out.left==0 && w.robot.positionKnown(), ""); CHECK(w.robot.addStop(1), ""); CHECK(w.until(Status::Unloading, 40), ""); CHECK(w.stops[0]==1, ""); }
  { World w; Tuning t; t.kp=NAN; CHECK(!w.robot.setTuning(t), ""); t=Tuning(); t.cruise=60; CHECK(!w.robot.setTuning(t), ""); }
}
static void sweep() {
  puts("  cruise  motors  pull   result");
  for (double cr : {25., 30., 35., 40., 45., 50.}) for (double g : {0.6, 0.9, 1.2}) for (double b : {1.0, 0.85}) {
    World w; w.gain=g; w.bias=b; w.noise=0.002; Tuning t; t.cruise=cr; w.robot.setTuning(t); w.robot.addStop(1); w.robot.addStop(2);
    int n=0; while (w.robot.status()!=Status::Idle && n++<200*300) w.step();
    bool ok = w.robot.positionKnown() && (w.stops==vector<int>{1,2});
    printf("  %4.0f%%   x%.1f    %.2f   %s  %.1f cm\n", cr, g, b, ok?"ok  ":"FAIL", w.maxOff);
    CHECK(ok, "cruise %.0f", cr);
  }
}
int main(int argc, char** argv) {
  buildTrack();
  #define RUN(f) if (argc < 2 || !strcmp(argv[1], #f)) { puts(#f); f(); }
  RUN(mission); RUN(obstacle); RUN(manyLaps); RUN(addWhileMoving); RUN(startOnHomeLine); RUN(manual); RUN(faults); RUN(sweep);
  printf("%s\n", failures ? "FAILED" : "All passed"); return failures != 0;
}
