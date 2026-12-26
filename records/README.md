# Records

Private app. This folder holds only a sign-in page and encrypted files.

- `index.html`, `shell.js`: sign-in with a second step, then unlocks `app.bin` in the browser
- `app.bin`: the app; `src.bin`: its source, database scripts and tests
- The key is a single value in the app's database, given out only after two-step sign-in

To change it: `RECORDS_KEY=... node open.mjs <folder>` unpacks the source. Run the tests, then
`RECORDS_KEY=... node tools/build.mjs <this folder>` seals a new build. Never commit the unpacked source here.
