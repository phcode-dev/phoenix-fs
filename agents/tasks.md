# Tasks

The complete task list: every task with its details, findings and status, including finished ones. The big-picture
view is in [high-level-todos.md](high-level-todos.md).

This file needs garbage collection from time to time: remove tasks under "Done" once they are no longer useful
as a reference, and drop notes that have gone stale. Last garbage collected on 2026-12-25.

## Open

5.0.0 is published to npm (2026-12-24) and Phoenix and Phoenix desktop use it (branch `ai` in both repos). Nothing
here blocks anyone. The Windows watcher and network share items need the Phoenix Electron app to check in, the
Electron port of Phoenix desktop is partly done.

### Watcher
`_watch` in `src-node/phoenix-fs.js` uses chokidar 6 with no `depth` limit, so macOS and Windows get one recursive
watch for the whole tree. If that fails to start it watches again with `backend: 'native'` (one watch for each
directory), and if that fails too the watch is rejected. Polling is never used on its own as it is too costly for
large folders (decided 2026-12-24), only with the `usePolling` option of `fs.watchAsync`.
- [ ] No test covers the rename of a folder with nested folders under a watcher in Windows. That was the bug the
      recursive watch fixed: with one watch for each directory (`depth: 99`, or the `native` fallback) the rename
      fails with `EPERM` / "Access is denied". Confirmed fixed in the Phoenix Electron app on Windows (2026-12-25).
- [ ] `fs.watchAsync` gives no events in volume GUID paths (`/tauri/volume/GUID/...`). Seen with chokidar 3, which
      turned the path into `/?/Volume{GUID}/...`. Not checked again with chokidar 6.
- [ ] Deleting a folder inside a watched network share folder gives no `unlinkDir` event with the native watch.
      Seen with chokidar 3.6 over `\\localhost\c$`, not checked again with chokidar 6. Polling a share gave all
      events including `unlinkDir` (chokidar 6, Windows VM). The UNC watch test does not assert this event.
- [ ] Some network file systems cannot be watched natively, the watch is rejected there:
  - `\\localhost\C$` in the GitHub windows runners: `UNKNOWN: unknown error, watch` with both native backends. It
    works on the Windows VM. Cause not known. The network share watch test watches with `usePolling` in that
    case.
  - VirtualBox shared folders (`\\VBoxSvr\share` or as a mapped drive letter): `fs.watch` throws `EISDIR`.
  - Open: should Phoenix watch such paths with `usePolling`? Phoenix gets the error in its watch callback.
- [ ] Watching a share is only tested over the SMB loopback (`\\localhost\c$`). A share in another machine is
      untested, Windows can drop change notifications there under load.
- Large tree numbers for reference (`node_modules`, about 5,400 folders and 40,000 files, no ignore list):
  Windows VM recursive is ready in 2.6 s with 180 MB, one watch for each directory in 3.4 s with 327 MB. Mac mini
  recursive is ready in 0.7 s with 146 MB, one watch for each directory was not ready after 3 minutes. chokidar
  scans the whole tree at start, so memory grows with the entry count. Linux has no recursive watch and uses one
  inotify watch for each directory.

### Windows: network shares, volumes and drives
- [ ] `readdir('/tauri')` lists only drive letters and `readdir('/tauri/unc/server')` is empty. Shares of a server
      could be listed with `net view \\server`. Not done.
- [ ] Deleting a drive root (`fs.unlink('/tauri/c')`) is not refused, unlike the share and volume roots.
- [ ] Volume GUID paths are not tested against a real writable volume without a drive letter. The two on the
      Windows VM are system partitions, one could be listed and the other gave `EPERM`.
- [ ] Check `fsutil fsinfo drives` on Windows 11, Windows Server, ARM64 and a non-English Windows. Only tested on
      Windows 10 Pro 19045 (English UK, x64, not elevated) so far.
- [ ] Check the drive letter probing fallback against a real disconnected network drive and an empty DVD drive.
      Only simulated with a fake `access` so far.
- [ ] The root dir tests in `test/test-dir.browser.js` still wait up to 10s. Lower it once the fsutil path has
      been green in CI for a while.

### Consumers of 5.x
- [ ] Not checked: `phoenix-pro` and other consumers of `readdir` with `withFileTypes`. They get only the name
      and type with 5.x and must ask for `withFileStats` if they need stats.
- 5.x has no Tauri backend: under Tauri the file dialogs throw `ENOSYS` and `/tauri` paths work only through the
  node websocket. Use 4.x for Tauri builds.

### Code health
- [ ] SonarCloud: 22 "promise not handled" findings from 2022-2024 in `src/fslib_native.js` (17) and
      `src/fslib_mounts.js` (5), calls to async functions that take a callback. Not fixing these now (decided
      2026-12-24). The gate fails on any PR that touches these two files, as it counts them as new code then.
- [ ] `src-node`, `src-electron` and `scripts` are not linted and have indent/semicolon lint errors.
- [ ] `overrides` in package.json pins `@lezer/lr` to 1.4.13: `@mischnic/json-sourcemap` (used by parcel) asks it
      for a dialect that its grammar does not define, and 1.4.14 throws for that ("Undefined dialect json
      specified"). Remove the override once json-sourcemap or lezer fix it.
- [ ] No test creates symbolic links. The root dir test checks that the type listing agrees with the stats on
      what is a directory, which covers the links in `/` in linux and mac. Windows junctions are not checked.

### Tests and CI: things to watch
Each of these was seen in CI and has a mitigation in place. If it happens again, the cause needs a look.
- [ ] windows-11-arm (`92f35f4`, 2026-12-24): all tests passed, then the electron test shell never exited after
      "Initiating graceful shutdown..." and the step hit its timeout. Seen once. The test shell now forces the
      exit 10s after the shutdown starts (`src-electron/main.js`), and `scripts/test-electron.js` does not wait
      for more than 5s after electron exits.
- [ ] windows-latest (`2cfe14e`, 2026-12-24): `watch for file and folder creation/deletion and change` got no
      change event within 10s, twice. The test rewrote the file with the same content right after the add event.
      It now waits 500ms and writes different content.
- [ ] Watcher tests timed out at mocha's default 2s on slow runners (2026-12-23). The watcher suites now have a
      30s timeout.
- [ ] The test step timeout is 10 minutes. The slowest run seen is 9m1s in the intel mac runner. Raising it to 15
      minutes is not decided.
- The suite gets timeouts in unrelated tests if two runs share a machine (Eg. Linux and the Windows VM, which
  is hosted on the same machine). Run them one after the other.
- The browser tests (`http://localhost:8080/test/` in Chrome with a mounted native folder) are not run by CI.
  245 passed on 2026-12-24.

## Done

Kept as a reference for how things work and why.

- [x] 2026-12-23: Dropped Tauri support, version 5.0.0. `/tauri/` paths and `Tauri` named APIs kept for
      backward compatibility. Electron works on Linux, Windows and macOS. The node websocket server source moved
      from `src-tauri/node-src` to `src-node`, the published `dist/phoenix-fs.js` path is unchanged.
- [x] 2026-12-23: Cross platform test runner `scripts/test-electron.js`. CI runs the Electron tests on macOS
      (arm64, intel), Ubuntu (x64, arm64) and Windows (x64, arm64). CLA check removed.
- [x] 2026-12-23: Windows drive listing uses `fsutil fsinfo drives` first (reads assigned letters, does not touch
      the drives) with a 5s cache of its response. If fsutil has not answered in 2s, drive letters are probed and
      the letters that respond within 2s are returned (or the first one to respond after that, capped at 20s).
      Done in both `src-electron/main-fs-ipc.js` and `src-node/phoenix-fs.js`. fsutil took about 40ms on the
      Windows VM.
- [x] 2026-12-23: Windows network shares are under the reserved `unc` segment, Windows only.
  - `\\server\share\dir\a.txt` <-> `/tauri/unc/server/share/dir/a.txt`. The long path forms
    `\\?\UNC\server\share\a.txt` and `\\?\c:\dir\a.txt` are accepted by `getTauriVirtualPath`.
  - No collision: the first segment after `/tauri/` is a single drive letter in Windows. In Linux/Mac
    `/tauri/unc/...` stays the real folder `/unc/...`.
  - `/tauri/unc` and `/tauri/unc/server` are virtual dir roots (`fs.isWindowsUNCVirtualDirRoot`). `stat` reports a
    directory, `readdir` returns an empty list, and mkdir/unlink/rename/copy/watch/readFile/writeFile are refused.
    `fs.getTauriPlatformPath` returns `\\` and `\\server` for them, but the internal `Utils.getTauriPlatformPath`
    used for file io throws, as node reads `\\server` as `\server` in the current drive.
  - The share root `/tauri/unc/server/share` (`fs.isWindowsUNCShareRoot`) cannot be deleted or renamed.
  - chokidar calls the `ignored` function with one leading backslash for UNC paths (`\server\share\dir`), the
    watcher filter in `src-node/phoenix-fs.js` handles that.
  - Tests are in `test/test-unc.browser.js`. The io and watch tests use the admin share of the local drive
    (`\\localhost\c$\...`) and are skipped if it is not accessible.
- [x] 2026-12-24: Windows volumes without a drive letter. `\\?\Volume{GUID}\dir` <-> `/tauri/volume/GUID/dir`, GUID
      without the braces, same idea as `/tauri/unc`.
  - `fs.isWindowsVolumeVirtualDirRoot` (`/tauri/volume`) and `fs.isWindowsVolumeRoot` (`/tauri/volume/GUID`) have
    the same guards as the network share roots.
  - `fs.readdir('/tauri/volume')` lists the volumes that have no drive letter and no folder mount point, read
    with `mountvol` (about 40ms, works without elevation, parsed without relying on the localized "no mount
    points" text). Electron api `getWindowsVolumes`, node ws command `getWinVolumes`. `/tauri` still lists only
    the drive letters, as these volumes are mostly EFI and recovery partitions.
  - node cannot stat the volume root (`EISDIR`), so its stat is answered by reading it.
  - Tests in `test/test-volume.browser.js` use the volume GUID path of the drive that has the app data dir.
- [x] 2026-12-24: `fs.readdir` options, breaking change in 5.0.0. `withFileTypes` returns only the name and type
      of each entry like node (`Dirent` in `src/utils.js`), with no stat for each entry. `withFileStats` returns
      the full stats that `withFileTypes` used to return (that was the Filer convention). With both, stats.
  - Symbolic links with `withFileTypes`: `isSymbolicLink()` is true and `isFile()` or `isDirectory()` tells what
    the link points to (not like node, where both are false). Only the links are read for that. Both are false
    if the target cannot be read. `withFileStats` follows links and does not say that the entry is a link.
  - An entry that cannot be read (Eg. `pagefile.sys`, `EPERM`) is listed with the type the directory listing
    gave and no other details (size 0, no times), the listing does not fail as a whole.
  - Phoenix asks for `{withFileTypes: true, withFileStats: true}`, which gives stats with 4.x and 5.x. Checked in
    the Phoenix app in Windows on 2026-12-25.
- [x] 2026-12-24: Electron file dialogs. Save as in Phoenix Code failed with `openElectronFileSaveDialogueAsync
      is not a function` in the released 4.x, fixed in v5. Tests in `test/test-dialog.browser.js`: the test shell
      replaces the electron dialog functions with ones that answer with canned paths (`test-mock-dialogs` in
      `src-electron/main-app-ipc.js`), so the native dialog itself is not covered. Open Folder and Save As work in
      the Phoenix app (user verified, 2026-12-25).
- [x] 2026-12-24: Major dependency upgrades: chokidar 3 -> 6 (ESM only, needs Node 20.19+, `require` still
      works), parcel 2.9.3 -> 2.16.4, eslint 8 -> 10 with a flat config in `eslint.config.js`, electron 40 -> 45
      in the test shell, ignore 5 -> 7, iconv-lite 0.6 -> 0.7, open-cli 7 -> 9. `idb` and `workbox-window`
      removed, nothing used them (idb is vendored in `src/thirdparty`).
- [x] 2026-12-24: GitHub actions on Node 24 based versions: `actions/checkout` v7, `actions/setup-node` v7,
      `github/codeql-action` v4. The npm publish is a push to the `npm` branch (trusted publishing).
- [x] 2026-12-24: Phoenix desktop shell (`phoenix-desktop/src-electron`): `main-fs-ipc.js` is the same file as
      `src-electron/main-fs-ipc.js` here, and the `electronFSAPI` block of `preload.js` is the same too. Keep
      them in step when the handlers change here.
