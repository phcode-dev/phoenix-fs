# High level todos

Only the big-picture items live here, one or two lines each. The detailed steps, findings and status for each
item are in [tasks.md](tasks.md). Keep this file short.

The first three are in the order they will be done. The two after the release can only be done after the
Electron port of Phoenix desktop is done (decided on 2026-12-24).

- [ ] **Windows: volumes without a drive letter** - `/tauri/volume/GUID` paths work and `/tauri/volume` lists
      them. Open: no watch events in these paths. The Phoenix desktop shell change is made, not committed.
- [x] **Major dependency upgrades** - parcel, electron, chokidar 6, ignore, eslint 10 and others. Merged to main.
- [ ] **Release 5.0.0** - PR #87 is merged to main on 2026-12-24 (Tauri removed, Electron on mac/windows/linux).
      Open: publish to npm (push to the `npm` branch).
- [ ] **Windows: watcher blocks folder rename** (after the Electron port) - fixed by chokidar 6 with the depth limit removed (checked with
      a script on the Windows VM). Open: confirm in the Phoenix app, add a test.
- [ ] **Windows: network share follow ups** (after the Electron port) - `/tauri/unc/server/share` paths work. Open: watchers in network file
      systems that have no change notifications (Eg. VirtualBox shared folders), listing shares.
