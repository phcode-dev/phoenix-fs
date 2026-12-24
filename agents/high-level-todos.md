# High level todos

Only the big-picture items live here, one or two lines each. The detailed steps, findings and status for each
item are in [tasks.md](tasks.md). Keep this file short.

The first three are in the order they will be done. The two after the release can only be done after the
Electron port of Phoenix desktop is done (decided on 2026-12-24).

- [ ] **Windows: volumes without a drive letter** - `/tauri/volume/GUID` paths work and `/tauri/volume` lists
      them. Open: no watch events in these paths. The Phoenix desktop shell change is made, not committed.
- [ ] **Major dependency upgrades** - done and pushed (parcel, electron, chokidar 6, ignore, eslint 10 and others).
      Tests pass in Linux, the Mac mini and the Windows VM. Open: CI on the 6 runners.
- [ ] **Release 5.0.0** - merge PR #87 (Tauri removed, Electron on mac/windows/linux) and publish to npm.
- [ ] **Windows: watcher blocks folder rename** (after the Electron port) - fixed by chokidar 6 with the depth limit removed (checked with
      a script on the Windows VM). Open: confirm in the Phoenix app, add a test.
- [ ] **Windows: network share follow ups** (after the Electron port) - `/tauri/unc/server/share` paths work. Open: watchers in network file
      systems that have no change notifications (Eg. VirtualBox shared folders), listing shares.
