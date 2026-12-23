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

### Major dependency upgrades
- [ ] parcel 2.9.3 -> 2.16.x. Tried 2.16.4 on 2026-12-23: build fails with "Undefined dialect json specified".
- [ ] electron 40 -> 45
- [ ] chokidar 3 -> 6 (does not fix the Windows rename issue above)
- [ ] ignore 5 -> 7
- [ ] eslint 8 -> 10
- [ ] idb 7 -> 8, iconv-lite 0.6 -> 0.7, workbox-window 4 -> 7, open-cli 7 -> 9

### Windows: network share support
- [ ] Support UNC paths (`\\server\share\...`) that are not mapped to a drive letter. Shares mapped to a drive
      letter already work.
  - This is a live bug too: if the user picks a folder in an unmapped network share in the open/save dialog,
    the dialog returns a UNC path and `getTauriVirtualPath` throws "Invalid Windows path format".
  - **Design (agreed 2026-12-23, not implemented):** map UNC paths under a reserved `unc` segment, Windows only.
    - `\\server\share\dir\a.txt` <-> `/tauri/unc/server/share/dir/a.txt`
    - `\\?\UNC\server\share\a.txt` (long path form) -> `/tauri/unc/server/share/a.txt`
    - `C:\dir\a.txt` <-> `/tauri/c/dir/a.txt` stays as is.
    - No collision: in Windows the first segment after `/tauri/` must be a single drive letter, so `unc` is
      always invalid today. In Linux/Mac `/tauri/unc/...` stays the real folder `/unc/...`.
  - Changes needed:
    - `getTauriPlatformPath` and `getTauriVirtualPath` in `src/utils.js` need the `unc` branch both ways. Today
      the first turns `/tauri/unc/server/...` into `unc:\server\...`.
    - `/tauri/unc` and `/tauri/unc/server` are virtual levels, not real folders. `stat` must report them as
      directories (the recursive `mkdirs` walks up and stats each parent). Listing them returns empty or an
      error. Rename and delete on them are refused like the `/tauri` root.
    - `readdir('/tauri')` still lists only drive letters, there is no cheap way to enumerate network servers.
  - Everything below the share should work as Node accepts UNC paths natively. Untested.
  - Watchers under `/tauri/unc/` may need polling, as change notifications on network shares are often
    unreliable in Windows. Needs a real share to test.

### Windows: volumes without a drive letter
- [ ] Support volumes that have no drive letter and are reachable only as `\\?\Volume{GUID}\`.
  - Drive letters are always a single letter A to Z, so the `/tauri` root lists at most 26 drives and these
    volumes are neither listed nor addressable.
  - Volumes mounted into a folder (for example `C:\Data\Disk2`) already work, as they appear as a normal folder.
  - Same idea as the `unc` design above could be used: `/tauri/volume/{GUID}/...`.
  - Needs a way to enumerate them (drive letter probing and
    the current PowerShell query do not return them).

### Windows: drive listing follow ups
- [ ] Check `fsutil fsinfo drives` on Windows 11, Windows Server, ARM64 and a non-English Windows. Only tested on
      Windows 10 Pro 19045 (English UK, x64, not elevated) so far.
- [ ] Check the probing fallback against a real disconnected network drive and an empty DVD drive. Only
      simulated with a fake `access` so far.
- [ ] The root dir tests in `test/test-dir.browser.js` still wait up to 10s. Lower it once the fsutil path has
      been green in CI for a while.

### Tests
- [ ] Watcher tests timed out at mocha's default 2s in CI on slow runners (ubuntu-latest and windows-11-arm on
      2026-12-23, different tests each time). The watcher suites now have a 30s timeout. If they still fail,
      the events are not arriving at all and the watcher itself needs a look.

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
- [x] 2026-12-23: Windows drive listing uses `fsutil fsinfo drives` first (reads assigned letters, does not touch
      the drives) with a 5s cache of its response. If fsutil has not answered in 2s, drive letters are probed and
      the letters that respond within 2s are returned (or the first one to respond after that, capped at 20s).
      fsutil is left running for up to 20s and its response is cached for the next calls. Done in both
      `src-electron/main-fs-ipc.js` and `src-node/phoenix-fs.js`. Replaced the PowerShell query that took 2.8s to
      5.6s on the first call in CI; fsutil took about 40ms on the Windows VM.
