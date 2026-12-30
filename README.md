Mime Device JS Library
======================

A collection of libraries used for building the browser based apps for MeArm and Mirobot
Installing
----------

    npm install

The old Grunt plugins declare conflicting peer dependencies, so `.npmrc` sets `legacy-peer-deps`.

Building the robot UIs
----------------------

    npm run build:mearm-wifi
    npm run build:mirobot

These build the browser UI that each robot's WiFi firmware serves, into `dist/<target>/`:

| Target | Firmware | Sketch folder |
|--------|----------|---------------|
| `mearm-wifi` | [MeArm-Wifi](https://github.com/mimeindustries/MeArm-Wifi) | `examples/MeArm-WiFi` |
| `mirobot` | [mirobot-arduino](https://github.com/mimeindustries/mirobot-arduino) (v3) | `examples/firmware-v3` |

Each build has:

- `web.h`: the main page, favicon, `base.css/js` and the built-in drag and drop UI (`BuiltinUI.css/js`), gzipped
  and written as PROGMEM byte arrays. It replaces the sketch's `web.h` and is compiled into the firmware. It starts
  with a comment giving the date and time it was built and the branch and commit it came from, so you can check
  which UI a sketch is about to compile in.
- `data/`: the apps (Blockly, JavaScript, Python, Snap!, Calibrate, and on Mirobot also Point & Click, Remote
  Control and Draw an SVG), the code editor, `apps.json` and media. It replaces the sketch's `data/` folder and is uploaded to the board's
  filesystem.

Both work on every board the [Marceau](https://github.com/mimeindustries/Marceau) library supports: ESP32, ESP8266,
and the Raspberry Pi Pico W and Pico 2 W. The `data/` folder is about 1.1MB, and takes up to 1.3MB because the
filesystem rounds each file up to whole blocks. So before uploading it choose a flash layout with enough space:

| Board | Filesystem |
|-------|------------|
| ESP8266 | 2MB, e.g. `4MB (FS:2MB OTA:~1019KB)`. It doesn't fit in the 1MB one |
| ESP32 | at least 1.4MB |
| Pico 2 W | 2MB |
| Pico W | none, with a MeArm built with `--embed`. Or 1MB, if it's built with `--small` |

`--small` leaves out the checking of JavaScript while it's being typed, and Blockly's sounds:

    npm run build:mearm-wifi -- --small

`--embed` puts the apps in `web.h` as well, so there's no `data/` folder to upload and the board doesn't need a
filesystem. The sketch is then about 1.6MB, which fits on a Pico W or Pico 2 W but not on an ESP8266:

    npm run build:mearm-wifi -- --embed --out ../MeArm-Wifi/examples/MeArm-Pico-W/src

The page adds a version to the addresses of the other files, made from their contents. That makes browsers get
everything again after an update, instead of using old copies.

To write straight into a firmware checkout (existing files are overwritten, others are left alone):

    npm run build:mearm-wifi -- --out ../MeArm-Wifi/examples/MeArm-WiFi
    npm run build:mirobot -- --out ../mirobot-arduino/examples/firmware-v3

Which source files go into each output file is set at the top of `tools/build-ui.js`. The parts specific to each
robot are in `src/mearm-wifi/` and `src/mirobot/`: `index.html`, `apps.json`, and in `apps/` the start-up code
for each app (the `init()` function that `index.html` calls once the app's script has loaded).

How MeArm looks is in `src/mearm-wifi/theme/`. Its CSS goes after the CSS that's shared with Mirobot, so changing it
doesn't change Mirobot. The colours are at the top of `base.scss`. Blockly has
its own ones, in `src/blockly/mearm-blockly.js`. It
also has the logo, and the Roboto font (with only the characters that the pages need, see `roboto-LICENSE.txt`).

What's included
---------------

| Part | Version | Where |
|------|---------|-------|
| [Blockly](https://github.com/google/blockly) | 13.5.1 | `src/blockly/13.5.1` |
| [Snap!](https://github.com/jmoenig/Snap) | 12.4.6 | `src/snap/12.4.6` |
| [Skulpt](https://github.com/skulpt/skulpt) (Python 3.7) | 1.2.0 | `src/python/skulpt/1.2.0` |
| [Ace](https://github.com/ajaxorg/ace) | 1.45.2 | `src/editor/ace/1.45.2` |

These are the original files. Everything that's added for the robots is outside of those folders: the blocks are in
`src/blockly/` and `src/snap/`, and the Python modules are `src/python/mirobot.py` and `mearm.py`. The older versions are
still in `src/` but the builds don't use them. Programs saved with the older versions still open.

The slack, wheel balance, speed, drawings saved on the robot, and accurate arcs need Mirobot firmware 3.1.2 or newer. The
apps check the version, and leave those things out with older firmware.

Tests
-----

    npm test

This builds the pages for both robots and tries them in a browser with a pretend robot. The first time, get the browser
with `npx playwright install chromium`.
