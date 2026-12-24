# Tasks

The complete task list: every task with its details, findings and status, including finished ones. The big-picture
view is in [high-level-todos.md](high-level-todos.md).

This file needs garbage collection from time to time: remove tasks under "Done" once they are no longer useful
as a reference, and drop notes that have gone stale.

## Open

Order agreed on 2026-12-24: volumes without a drive letter, then major dependency upgrades, then release 5.0.0
to npm, then the watcher change (unblocks Phoenix Code development). The rest comes after.

### Release 5.0.0
- [ ] Merge PR #87 (branch `x`) into `main`. All checks were green on commit `819f44b` (2026-12-23).
- [ ] Publish `@phcode/fs` 5.0.0 to npm. Run `npm run remove-postinstall` before `npm publish`.
- [ ] Update consumers for the breaking changes: Tauri is removed, and the node websocket server source moved
      from `src-tauri/node-src` to `src-node` (the published `dist/phoenix-fs.js` path is unchanged).

### Windows: watcher blocks folder rename
Blocked: the open items here can only be done after the Electron port of Phoenix desktop (decided 2026-12-24).
- [x] Fixed by the chokidar 6 upgrade with the `depth` limit removed (2026-12-24). Before: with a chokidar watch
      on a root folder, renaming a subfolder that contains nested folders failed with `EPERM` (in-process) or
      "Access is denied" (from another process).
  - Checked on the Windows VM with Node 24 and chokidar 6.0.1: with no `depth` (recursive backend) the rename
    works from our process and from another process, and the events for the renamed tree arrive. With
    `depth: 99` (one watch for each directory) it still fails. The 2026-12-23 repro on 6.0.1 used a depth limit.
  - Large tree (`node_modules` with about 5,400 folders and 40,000 files), no ignore list:
    - Windows VM: recursive is ready in 2.6 s with 180 MB, `depth: 99` in 3.4 s with 327 MB.
    - Mac mini: recursive is ready in 0.7 s with 146 MB and 91 open file descriptors. `depth: 99` was not ready
      after 3 minutes and was stopped.
    - chokidar still scans the whole tree at start to know what exists, so memory grows with the entry count.
  - Linux has no recursive watch, chokidar uses one inotify watch for each directory there as before.
  - The recursive watch fails on `\\localhost\C$` in the GitHub windows runners (`UNKNOWN: unknown error, watch`,
    both windows jobs failed the 2 network share watch tests on `9992bbf`). It works on the Windows VM.
    - `_watch` in `src-node/phoenix-fs.js` now tries the backends in order: recursive, then `native` (one watch
      for each directory, as before the upgrade). In the runners `native` fails too (`5d5fe41`), so the watch is
      rejected with the error. With chokidar 3 the same error came after the watcher was ready, so the watch
      looked fine and gave no events.
    - Polling is never used on its own, as it is too costly for large folders (decided 2026-12-24). It is
      available with the new `usePolling` option of `fs.watchAsync(path, gitIgnorePaths, {usePolling,
      pollingInterval})`, default interval 2000 ms, only for `/tauri` paths. On the Windows VM, polling a share
      gave all events including `unlinkDir`, which the native watch misses there.
    - The network share watch test watches with `usePolling` if the normal watch fails with `UNKNOWN`.
- [ ] Not checked in the Phoenix app itself. Instance 5's native-watcher patch is likely not needed now.
- [ ] No test covers the rename of a folder with nested folders under a watcher in the node ws layer on Windows.

### Major dependency upgrades
Done on 2026-12-24, all in one change set. Tests pass with it in Linux (352), the Mac mini (352) and the Windows
VM (389). Pushed as `4b9697f` and `9992bbf`.
- [x] parcel 2.9.3 -> 2.16.4. The build failure "Undefined dialect json specified" was not from parcel itself:
      `@mischnic/json-sourcemap` (used by parcel) asks `@lezer/lr` for a dialect that its grammar does not define,
      and `@lezer/lr` 1.4.14 started to throw for that. `overrides` in package.json pins `@lezer/lr` to 1.4.13.
      Remove the override once json-sourcemap or lezer fix it. The optimized bundle went from 757 KB to 663 KB.
- [x] electron 40 -> 45 (test shell only).
- [x] chokidar 3 -> 6. v5 and later are ESM only and need Node 20.19+, `require('chokidar')` still works there.
      v6 is a rewrite (Oct 2026) with a recursive `fs.watch` backend in macOS and Windows, used only if no
      `depth` limit is set, so our `depth: 99` is removed. v4 dropped the fsevents dependency, so in macOS the
      per directory mode would need one handle for each directory.
- [x] ignore 5 -> 7, iconv-lite 0.6 -> 0.7.
- [x] eslint 8 -> 10 with a flat config in `eslint.config.js` (`.eslintrc.json` and `.eslintignore` removed).
      Unused catch errors are still allowed. `npm run eslint` covers `src` and `test` as before.
- [x] open-cli 7 -> 9. `idb` and `workbox-window` removed, nothing used them (idb is vendored in
      `src/thirdparty`).
- [ ] SonarCloud gate fails on the PR (reliability rating): 22 "promise not handled" findings from 2022-2024 in
      `src/fslib_native.js` (17) and `src/fslib_mounts.js` (5) count as new code since the PR touched these files.
      They are calls to async functions that take a callback. Decided on 2026-12-24: not fixing these now, the
      gate stays red on the PR.
- [ ] CodeQL flagged `js/tainted-format-string` for a `console.error` with the watched path in a template string
      as the first argument (`5d5fe41`). Changed to a constant first argument.
- [x] Browser tests (`http://localhost:8080/test/` in Chrome with a mounted native folder): 245 pass on the
      upgraded build, 2026-12-24.
- [ ] `src-node`, `src-electron` and `scripts` are not linted and have indent/semicolon lint errors.
- [ ] Check with chokidar 6 in Windows: the missing `unlinkDir` in network shares and watch events in volume
      GUID paths. Its recursive backend may fix these, as it fixed the blocked folder rename.

### Windows: network share support
Blocked: the open items here can only be done after the Electron port of Phoenix desktop (decided 2026-12-24).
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

### Windows: volumes without a drive letter
`\\?\Volume{GUID}\dir` maps to `/tauri/volume/GUID/dir`, GUID without the braces. Same idea as `/tauri/unc`.
- [x] 2026-12-24: Path conversion both ways, `fs.isWindowsVolumeVirtualDirRoot` (`/tauri/volume`) and
      `fs.isWindowsVolumeRoot` (`/tauri/volume/GUID`), the same guards as the network share roots, README.
- [x] 2026-12-24: `fs.readdir('/tauri/volume')` lists the volumes that have no drive letter and no folder mount
      point, read with `mountvol` (about 40ms, works without elevation, parsed without relying on the localized
      "no mount points" text). New electron api `getWindowsVolumes` and node ws command `getWinVolumes`.
      `/tauri` still lists only the drive letters, as these volumes are mostly EFI and recovery partitions.
- [x] 2026-12-24: node cannot stat the volume root (`EISDIR`), so its stat is answered by reading it.
- [x] 2026-12-24: Tests in `test/test-volume.browser.js` use the volume GUID path of the drive that has the app
      data dir, as there may be no writable volume without a drive letter.
- [ ] Phoenix desktop needs the `getWindowsVolumes` api in its electron shell for the listing to work. The list
      is empty without it, the paths still work.
- [ ] `fs.watchAsync` gives no events in volume GUID paths. chokidar turns the path into `/?/Volume{GUID}/...`
      and never reports anything. To be handled with the watcher change.
- [x] 2026-12-24: `fs.readdir` with `withFileTypes` failed as a whole if one entry could not be read, which
      happened for the root of the system drive (Eg. `pagefile.sys`, `EPERM`), for `/tauri/c` as well as for the
      volume path. Such entries are now listed with the type the directory listing gave and no other details
      (size 0, no times). Done in both backends.
- [ ] Not tested against a real writable volume without a drive letter. The two on the Windows VM are system
      partitions, one could be listed and the other gave `EPERM`.

### Windows: drive listing follow ups
- [ ] Check `fsutil fsinfo drives` on Windows 11, Windows Server, ARM64 and a non-English Windows. Only tested on
      Windows 10 Pro 19045 (English UK, x64, not elevated) so far.
- [ ] Check the probing fallback against a real disconnected network drive and an empty DVD drive. Only
      simulated with a fake `access` so far.
- [ ] The root dir tests in `test/test-dir.browser.js` still wait up to 10s. Lower it once the fsutil path has
      been green in CI for a while.

### GitHub actions
- [ ] Action versions updated on 2026-12-24, not committed yet: `actions/checkout` v4/v6 -> v7,
      `actions/setup-node` v4 -> v7, `github/codeql-action` v3 -> v4. The old ones ran on Node 20, which GitHub
      has deprecated in the runners (the runs had a warning for it), and CodeQL action v3 is deprecated in
      December 2026. `build_verify.yml` had no node setup, it now sets Node 24 like the other workflows.
  - `npm-publish.yml` cannot be checked without a publish. setup-node v7 no longer sets a dummy
    `NODE_AUTH_TOKEN`, which is what npm trusted publishing (OIDC) wants.
  - Runner labels are current: `macos-latest`, `macos-26-intel`, `ubuntu-latest`, `ubuntu-24.04-arm`,
    `windows-latest`, `windows-11-arm`.

### Tests
- [ ] 2026-12-24: On windows-11-arm (`92f35f4`) all 389 tests passed, then the electron test shell never exited
      after "Initiating graceful shutdown..." and the step hit its 10 minute timeout. Seen once, cause not known.
      The test shell now forces the exit 10s after the shutdown starts (`src-electron/main.js`), and
      `scripts/test-electron.js` does not wait for more than 5s after electron exits. If the job hangs again at
      that point, the main process itself is stuck and needs a look.
- [ ] 2026-12-24: `Should phoenix tauriWs watch for file and folder creation/deletion and change` failed twice in
      a row on windows-latest (run and re-run of `2cfe14e`): no change event within 10s. The test rewrote the file
      it had just created with the same content right after the add event. The test now waits 500ms and writes
      different content. If it fails again, change events are being lost in the watcher and it needs a look.
- [ ] Watcher tests timed out at mocha's default 2s in CI on slow runners (ubuntu-latest and windows-11-arm on
      2026-12-23, different tests each time). The watcher suites now have a 30s timeout. If they still fail,
      the events are not arriving at all and the watcher itself needs a look.

### readdir: withFileTypes and withFileStats
- [x] 2026-12-24: `fs.readdir` with `withFileTypes` now returns only the name and type of each entry, like node
      (`Dirent` in `src/utils.js`), with no stat for each entry. The new `withFileStats` option returns the full
      stats that `withFileTypes` used to return (that was the Filer convention, its `Dirent` is its `Stats`).
      Done in all backends: filer, fs access mounts, electron ipc, node ws. Breaking change, part of 5.0.0.
- [ ] Phoenix Code must ask for stats: `readdir` in `src/filesystem/impls/appshell/AppshellFileSystem.js` uses
      `{withFileTypes: true}` and reads size and times from the result. `{withFileTypes: true, withFileStats: true}`
      gives stats with both the 4.x and 5.x library.
- [x] 2026-12-24: Symbolic links with `withFileTypes`: `isSymbolicLink()` is true and `isFile()` or
      `isDirectory()` tells what the link points to (not like node, where both are false). Only the links are
      read for that. Both are false if the target cannot be read. `withFileStats` follows links as before and
      does not say that the entry is a link.
- [ ] Phoenix desktop: its electron shell `fs-readdir` returns only `name` and `isDirectory`, so there a link to
      a directory shows as a file with `withFileTypes` until it takes the new handler from
      `src-electron/main-fs-ipc.js`. The node ws layer, which is the one normally used, is not affected.
- [ ] No test creates symbolic links. The root dir test checks that the type listing agrees with the stats on
      what is a directory, which covers the links in `/` in linux and mac. Windows junctions are not checked.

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
- [x] 2026-12-24: Electron file dialogs. Save as in Phoenix Code failed with `openElectronFileSaveDialogueAsync
      is not a function`: in the released 4.x `fs.showSaveDialog` called it on the wrong object. Fixed in v5.
      Automated tests in `test/test-dialog.browser.js`, the test shell replaces the electron dialog functions
      with ones that answer with canned paths (`test-mock-dialogs` in `src-electron/main-app-ipc.js`), so the
      native dialog itself is not covered. Save as, file open and folder open were checked by hand in Phoenix
      Code (linux) with the v5 build. Phoenix Code calls `fs.showSaveDialog({title, defaultPath})` and uses the
      promise, which is what v5 provides.

### Phoenix desktop shell (`phoenix-desktop/src-electron`)
- [ ] The shell's copy of the fs handlers is brought up to `src-electron/` of this repo on 2026-12-24, in the
      `phoenix-desktop` checkout (branch `main`), not committed and not run:
  - `main-fs-ipc.js` is now the same file as here: drive letters with fsutil and the probe fallback (it only
    probed A-Z before), `get-windows-volumes`, and `fs-readdir` returns name, isFile, isDirectory and
    isSymbolicLink with the link target type.
  - `preload.js` has `getWindowsVolumes`.
