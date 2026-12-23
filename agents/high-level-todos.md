# High level todos

Only the big-picture items live here, one or two lines each. The detailed steps, findings and status for each
item are in [tasks.md](tasks.md). Keep this file short.

- [ ] **Release 5.0.0** - merge PR #87 (Tauri removed, Electron on mac/windows/linux) and publish to npm.
- [ ] **Windows: watcher blocks folder rename** - a watched root prevents renaming a subfolder that has nested
      folders. Not fixed by upgrading chokidar.
- [ ] **Windows: slow drive listing over node websocket** - first call takes seconds as it launches PowerShell.
- [ ] **Major dependency upgrades** - electron, chokidar, ignore, eslint, parcel and others are behind by one
      or more major versions.
- [ ] **Windows: network share support** - UNC paths like `\\server\share` cannot be expressed as `/tauri/` paths.
- [ ] **Windows: volumes without a drive letter** - volumes reachable only as `\\?\Volume{GUID}\` are not
      listed or addressable.
