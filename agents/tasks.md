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
- [x] 2026-12-23: UNC paths are mapped under the reserved `unc` segment, Windows only.
  - `\\server\share\dir\a.txt` <-> `/tauri/unc/server/share/dir/a.txt`. The long path forms
    `\\?\UNC\server\share\a.txt` and `\\?\c:\dir\a.txt` are accepted by `getTauriVirtualPath`.
  - No collision: the first segment after `/tauri/` is a single drive letter in Windows. In Linux/Mac
    `/tauri/unc/...` stays the real folder `/unc/...`.
  - `/tauri/unc` and `/tauri/unc/server` are virtual dir roots (`fs.isWindowsUNCVirtualDirRoot`). `stat` reports a
    directory, `readdir` returns an empty list, and mkdir/unlink/rename/copy/watch/readFile/writeFile are refused.
    `fs.getTauriPlatformPath` returns `\\` and `\\server` for them, but the internal `Utils.getTauriPlatformPath`
    used for file io throws, as node reads `\\server` as `\server` in the current drive.
  - The share root `/tauri/unc/server/share` (`fs.isWindowsUNCShareRoot`) cannot be deleted or renamed.
  - Watcher fix in `src-node/phoenix-fs.js`: chokidar calls the `ignored` function with one leading backslash
    for UNC paths (`\server\share\dir`), so our filter rejected the watched root and no events arrived.
  - Tests are in `test/test-unc.browser.js`. The io and watch tests use the admin share of the local drive
    (`\\localhost\c$\...`) and are skipped if it is not accessible.
- [ ] Follow ups
  - Deleting a folder inside a watched network share folder gives no `unlinkDir` event. File add/change/delete
    and folder add events arrive. Seen with chokidar 3.6 over `\\localhost\c$`, with and without our ignore
    filter, while node's recursive `fs.watch` did report the delete. The UNC watch test does not assert this
    event. The native watcher planned for the folder rename bug may fix it, re-check then.
  - No watch events arrive over `\\localhost\c$` in the GitHub windows runners (windows-latest and windows-11-arm,
    2026-12-23), while file io there works and the same watch test passes in the Windows 10 VM. Cause not known:
    either the runners do not deliver change notifications over the admin share, or our code. The UNC watch
    test skips itself with a log line when no event arrives at all. Needs a debug run in CI that logs what
    chokidar and `fs.watch` see there.
  - Watchers do not work at all in VirtualBox shared folders, as `\\VBoxSvr\share` or as a mapped drive letter:
    `fs.watch` throws `EISDIR` and chokidar reports it as an error, so `fs.watchAsync` fails. Other network file
    systems that have no change notifications will behave the same. A polling fallback (chokidar `usePolling`)
    would fix it, at a cpu cost for large folders. Not decided.
  - Watching is only tested over the SMB loopback (`\\localhost\c$`). A share in another machine is untested,
    Windows can drop change notifications there under load.
  - `readdir('/tauri')` lists only drive letters and `readdir('/tauri/unc/server')` is empty. Shares of a server
    could be listed with `net view \\server`. Not done.
  - Deleting a drive root (`fs.unlink('/tauri/c')`) is not refused, unlike the share root. Found while doing this.

### Electron: file dialogs
- [x] 2026-12-24: Save as in Phoenix Code failed with `openElectronFileSaveDialogueAsync is not a function`.
      Cause: in the released 4.x, `fs.showSaveDialog` called that function on `fileSystemLib`, where it does not
      exist. Fixed in the v5 branch, `fs.showSaveDialog` now calls `fs.openTauriFileSaveDialogueAsync`. Phoenix
      Code gets the fix when it moves to v5 of `@phcode/fs`.
- [x] 2026-12-24: Automated tests for the save, file open and folder open dialogs in `test/test-dialog.browser.js`.
      The test shell replaces the electron dialog functions with ones that record the call and answer with
      canned paths (`test-mock-dialogs` in `src-electron/main-app-ipc.js`). Covers the options sent to electron
      and the paths returned, including network share paths in Windows. Does not cover the native dialog.
- [x] 2026-12-24: The dialog apis no longer write `defaultPath` into the options object of the caller.
- [x] 2026-12-24: Save as checked by hand in Phoenix Code (linux) with the v5 build substituted, it works.
- [ ] Check the file open and folder open native dialogs by hand in Phoenix Code with the v5 build.
- [ ] `fs.showSaveDialog` in the old Brackets api took `(title, initialPath, proposedNewFilename, callback)`.
      Ours takes one options object and returns a promise. Check that Phoenix Code calls it that way.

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
