# Tasks

The complete task list: every task with its details, findings and status, including finished ones. The big-picture
view is in [high-level-todos.md](high-level-todos.md).

This file needs garbage collection from time to time: remove tasks under "Done" once they are no longer useful
as a reference, and drop notes that have gone stale.

## Open

### Release 5.0.0
- [ ] Merge PR #87 (branch `x`) into `main`. All checks were green on commit `819f44b` (2026-12-23).
- [ ] Publish `@phcode/fs` 5.0.0 to npm. Run `npm run remove-postinstall` before `npm publish`.
- [ ] Update consumers for the breaking changes: Tauri is removed, and the node websocket server source moved
      from `src-tauri/node-src` to `src-node` (the published `dist/phoenix-fs.js` path is unchanged).

### Windows: watcher blocks folder rename
- [ ] Fix: with a chokidar watch on a root folder, renaming a subfolder that contains nested folders fails with
      `EPERM` (in-process) or "Access is denied" (from another process). Empty folders and folders with only
      files rename fine.
  - Reproduced on 2026-12-23 on Windows with Node 24, on chokidar 3.5.3, 4.0.3, 5.0.0 and 6.0.1.
  - Node's built-in `fs.watch(root, {recursive: true})` did not block the same rename and kept reporting events.
  - Likely approach: use recursive `fs.watch` on Windows in `src-node/phoenix-fs.js` and translate its events to
    the current add/change/unlink/addDir/unlinkDir events. Needs the watcher tests re-checked on all platforms.

### Windows: slow drive listing over node websocket
- [ ] `getWindowsDrives` in `src-node/phoenix-fs.js` launches PowerShell (`Get-CimInstance Win32_LogicalDisk`).
      In CI the first call took 2.8s to 5.6s; later calls about 0.4s.
  - The Electron IPC handler (`get-windows-drives` in `src-electron/main-fs-ipc.js`) probes `A:\` to `Z:\` with
    `fs.access` and takes about 11ms.
  - Probing may miss drives that exist but are not accessible (empty DVD drive, disconnected network drive).
    This is untested.
  - The root dir tests in `test/test-dir.browser.js` wait up to 10s because of this. Lower it once fixed.

### Major dependency upgrades
- [ ] parcel 2.9.3 -> 2.16.x. Tried 2.16.4 on 2026-12-23: build fails with "Undefined dialect json specified".
- [ ] electron 40 -> 45
- [ ] chokidar 3 -> 6 (does not fix the Windows rename issue above)
- [ ] ignore 5 -> 7
- [ ] eslint 8 -> 10
- [ ] idb 7 -> 8, iconv-lite 0.6 -> 0.7, workbox-window 4 -> 7, open-cli 7 -> 9

### Windows: network share support
- [ ] Support UNC paths (`\\server\share\...`) that are not mapped to a drive letter.
  - Today `getTauriVirtualPath` rejects anything that does not start with a single drive letter and a colon, and
    `/tauri/<letter>/...` cannot express a UNC path. Shares mapped to a drive letter already work.
  - Needs a virtual path scheme for shares, and `getTauriPlatformPath` / `getTauriVirtualPath` to convert both ways.
  - Decide how shares show up when listing the `/tauri` root, if at all.

### Windows: volumes without a drive letter
- [ ] Support volumes that have no drive letter and are reachable only as `\\?\Volume{GUID}\`.
  - Drive letters are always a single letter A to Z, so the `/tauri` root lists at most 26 drives and these
    volumes are neither listed nor addressable.
  - Volumes mounted into a folder (for example `C:\Data\Disk2`) already work, as they appear as a normal folder.
  - Needs a virtual path scheme for volume GUID paths, and a way to enumerate them (drive letter probing and
    the current PowerShell query do not return them).

### Tests
- [ ] Watcher test "tauri watch support multiple watchers concurrently on same dir" timed out once at its 2s
      limit on Linux (normally about 0.5s). Raise the timeout if it shows up in CI.

## Done

- [x] 2026-12-23: Electron works on Windows and macOS. Fixed `/tauri` root listing on Windows (was `ENOSYS`) and
      on macOS (inaccessible `/.VolumeIcon.icns`).
- [x] 2026-12-23: Cross platform test runner `scripts/test-electron.js`; background timer throttling disabled in
      the Electron test shell.
- [x] 2026-12-23: Dropped Tauri support, version 5.0.0. `/tauri/` paths and `Tauri` named APIs kept for
      backward compatibility.
- [x] 2026-12-23: Dependency updates within current majors (ws, chokidar, ignore, picomatch, string_decoder,
      http-server, electron).
- [x] 2026-12-23: CI runs Electron tests on macOS (arm64, intel), Ubuntu (x64, arm64) and Windows (x64, arm64).
      CLA check removed.
