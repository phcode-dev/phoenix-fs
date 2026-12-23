# High level todos

Only the big-picture items live here, one or two lines each. The detailed steps, findings and status for each
item are in [tasks.md](tasks.md). Keep this file short.

- [ ] **Release 5.0.0** - merge PR #87 (Tauri removed, Electron on mac/windows/linux) and publish to npm.
- [ ] **Windows: watcher blocks folder rename** - a watched root prevents renaming a subfolder that has nested
      folders. Not fixed by upgrading chokidar.
- [ ] **Major dependency upgrades** - electron, chokidar, ignore, eslint, parcel and others are behind by one
      or more major versions.
- [ ] **Windows: network share follow ups** - `/tauri/unc/server/share` paths work. Open: watchers in network file
      systems that have no change notifications (Eg. VirtualBox shared folders), listing shares.
- [ ] **Electron: file dialogs** - the save as dialog does not work. The file open and folder open dialog apis
      need to be checked too.
- [ ] **Windows: volumes without a drive letter** - volumes reachable only as `\\?\Volume{GUID}\` are not
      listed or addressable.
