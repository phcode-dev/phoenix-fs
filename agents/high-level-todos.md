# High level todos

Only the big-picture items live here, one or two lines each. The detailed steps, findings and status for each
item are in [tasks.md](tasks.md). Keep this file short.

The first four are in the order they will be done.

- [ ] **Windows: volumes without a drive letter** - `/tauri/volume/GUID` paths work and `/tauri/volume` lists
      them. Open: no watch events in these paths, Phoenix desktop needs the new `getWindowsVolumes` api.
- [ ] **Major dependency upgrades** - done locally (parcel, electron, chokidar 6, ignore, eslint 10 and others).
      Tests pass in Linux, the Mac mini and the Windows VM. Open: commit, and CI on the 6 runners.
- [ ] **Release 5.0.0** - merge PR #87 (Tauri removed, Electron on mac/windows/linux) and publish to npm.
- [ ] **Windows: watcher blocks folder rename** - a watched root prevents renaming a subfolder that has nested
      folders. Not fixed by upgrading chokidar. Unblocks Phoenix Code development.
- [ ] **Windows: network share follow ups** - `/tauri/unc/server/share` paths work. Open: watchers in network file
      systems that have no change notifications (Eg. VirtualBox shared folders), listing shares.
