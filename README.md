# Assemble: AKSHARA PATWA

**Enrollment number:** 26113014
**App built with:** React Native (Expo), Android APK
**Server built with:** Node.js, Express (roster kept in memory for now, no database yet)

> Status: this README is for Checkpoint 1. Roster download, offline marking and the unsent-marks queue are built. Sync, conflicts and student mode are **not built yet** and are marked as such below.

---

## 1. Run the server (one command)

**Needs:** Node.js 18 or newer (tested on Node 22) and npm.

```bash
cd server && npm install && npm start
```

- Port: 8000 by default. To change it: `PORT=9000 npm start`
- Roster CSV: `server/roster.csv` by default. To use another file: `ROSTER_PATH=/path/to/roster.csv npm start`
- Data is stored in: nothing yet. The server only loads the roster into memory at startup. Storage for sessions and marks comes with sync.
- How to wipe all data and start fresh: nothing to wipe yet. Stop the server and start it again.

Check it's up:

```bash
curl http://localhost:8000/health
```

You should see `{"status":"ok"}`. `http://localhost:8000/roster` lists all 600 students.

## 2. Install the app

- **APK (Android):** download it from the Releases page of this repository: sha256:2989b3dcb9e7007c3d92ee1fcab5f5796c499f5148c836dc6c1a741df68fdf6e. Open the file on the phone and tap Install. If the phone asks, allow installing from this source.
- **Build it yourself:**
  ```bash
  npm install
  npx eas-cli login
  npx eas-cli build -p android --profile preview
  ```
  This needs a free Expo account. The build runs on Expo's servers and gives a download link for the APK.
- **Quick look without installing (Expo Go):** `npm install`, then `npx expo start`, and scan the QR code with Expo Go.

**Pointing the app at the server:** the phone and the laptop must be on the **same Wi-Fi**. Find the laptop's address (Mac: `ipconfig getifaddr en0`, Windows: `ipconfig`, look for IPv4). In the app, type it into the address box under the buttons, for example `http://192.168.1.27:8000`. It is saved on the phone. No rebuild is needed.

## 3. Try it in airplane mode

1. Start the server (section 1). Open the app and enter the server address.
2. Tap **Download roster**. The line under the buttons shows `Students: 600`.
3. Turn on **airplane mode**.
4. Tap **P** (present) or **A** (absent) next to a few students. **Unsent marks** goes up with every tap. Tap **View unsent marks** to see the queue, newest first, each with its own number.
5. **Force-stop** the app from system settings (Settings, Apps, Assemble, Force stop) and reopen it. The roster, the colored buttons and the unsent marks are all still there.
6. Syncing the queue to the server: **not built yet.**
7. Conflicts screen and student mode: **not built yet.**

## 4. How it works

**Where does the queue of unsent marks live, and why there?**
In the phone's persistent storage (AsyncStorage), not in memory. Memory is erased when the operating system kills the app. Storage is a file on the phone that stays until the app is uninstalled.

**What happens to the queue when the app is killed mid-sync?**
Sync is not built yet. The plan: the app removes a mark from the queue only after the server's reply lists its `seq` as accepted, duplicate or rejected. If the app dies before that, the marks stay in the queue and are sent again, which is safe because the server ignores repeats.

**How do `device_id` and `seq` work in your app? Where is the counter stored, and what stops it from repeating after a restart?**
`device_id` is generated once, the first time the app opens, and saved. `seq` is a counter that goes up by one for each tap. Both are saved in the same stored object as the queue, written on every tap, so after a restart the counter continues from the saved number and never reuses one. The counter also lives in memory (a ref) and is updated immediately, so two very fast taps cannot get the same number.

**How does the server make sure a repeated or half-sent upload never creates duplicates?**
Not built yet. The plan: identify each mark by `(device_id, seq)` and ignore any pair already stored, and reject a request that is cut off or malformed without storing anything.

**How does the server detect a conflict, and what does a student see before it is resolved?**
Not built yet.

**How does the roster stay smooth with 600 names?**
The roster is saved on the phone after download, and the list uses `FlatList`, which draws only the rows that are on screen. Search filters the saved list in memory.

## 5. Tricky uploads result

Not run yet, because `/sessions` and `/sync` are not built.

## 6. Brownie points attempted

- [ ] Export to CSV
- [ ] Student disputes
- [ ] Reports with privacy
- [ ] Clock drift setting
- [ ] Self-marking with a rotating code

None yet.

## 7. Known issues and what I'd do next

- Sync, conflicts, session registration and student mode are not built yet. That is the next work.
- The server keeps nothing between restarts.
- The roster CSV is read by splitting each line on commas, which is fine for the given file but would break on names containing commas.
- The default server address in the app is my own test address. A new address must be typed in.

## 8. AI tools and references

I used Claude to plan the project, explain concepts and draft code, and I went through the code to understand it. Libraries: Expo, React Native, `@react-native-async-storage/async-storage`, Express.
## Change Request 01: Late

**What changed.** The app and server now accept a third status, `late`.
- server/server.js: added `late` to STATUSES. An unknown status such as `excused` is rejected for that one mark with the reason "unknown status". The rest of the upload is still accepted.
- src/queue.ts: added `late` to STATUSES, so the L button appears.
- src/api.ts: added the "Late" label to describeStatus.

**Conflicts.** Late vs present and late vs absent are conflicts. Late vs late agrees. Old uploads with only present and absent still work.

**Upgrade safety.**
- Same package (com.assemble.attendance) and same EAS signing key, so Android installs the new build over the old one.
- Storage keys are unchanged (assemble_state, assemble_roster, assemble_server).
- normalizeState() upgrades old saved data without dropping marks. Old marks with no session_id get the default session. The seq counter becomes the larger of the saved counter and the highest queued seq, so it never goes backwards.
- Tested in code: 18 checks cover legacy state, lost replies, taps during sync, two sessions and an unreachable server. The install-over test on a real Android phone is still to be done.

**Server tests.** IMG's tricky_uploads.py --late: 24/24 passed.

**What was awkward.** Three places must list the statuses (server, queue.ts, api.ts). Next time I would keep one shared list.