# G15: Autonomous delivery robot

Interactive 3D build guide and live demo for COE 381 Project C2, Group 15.

- **Build mode:** exploded view, seven assembly steps, colour-coded wiring, and a pin card for every part.
- **Demo mode:** the robot follows the line, stops for an obstacle and delivers to Stations A and B.
- **Manual drive:** drive it with the on-screen pad, the arrow keys or WASD.
- **Record demo clip:** saves a 1080p video. Use Chrome or Edge.

## Run it

Open `index.html` in a browser. Keep `vendor.js` beside it.

## Change it

The whole app is in `src/DeliveryRobot.tsx`. After an edit, with Node.js 18 or newer:

```
npm install
npm run check
npm run build
```

This rebuilds `index.html` and `vendor.js`. Commit both, so the page also opens straight from the repository.

## Deploy it

Import the repository in Vercel. `vercel.json` builds the site and publishes only `index.html` and `vendor.js`, so nothing else in the repository goes on the website. Each push to `main` deploys again.

## Good to know

The robot is simulated: five virtual sensors read the tape and steer the motors, with PWM capped at 70%. Speeds and steering gains are estimates and need tuning on the real robot.
