# High level todos

Only the big-picture items live here, one or two lines each. The detailed steps, findings and status for each
item are in [tasks.md](tasks.md). Keep this file short.

- [ ] **Windows: watcher blocks folder rename** - a watched root prevents renaming a subfolder that has nested
      folders. Not fixed by upgrading chokidar.
- [ ] **Major dependency upgrades** - electron, chokidar, ignore, eslint, parcel and others are behind by one
      or more major versions.
- [ ] **Windows: network share follow ups** - `/tauri/unc/server/share` paths work. Open: watchers in network file
      systems that have no change notifications (Eg. VirtualBox shared folders), listing shares.
- [ ] **Electron: file dialogs** - save as is fixed in v5 and the dialog apis have automated tests. Save as is
      confirmed in Phoenix Code. Open: check the file open and folder open dialogs by hand there.
- [ ] **Windows: volumes without a drive letter** - volumes reachable only as `\\?\Volume{GUID}\` are not
      listed or addressable.
- [ ] **Release 5.0.0** - the last step, after the other items here. Merge PR #87 (Tauri removed, Electron on
      mac/windows/linux) and publish to npm.
