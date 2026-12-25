# High level todos

Only the big-picture items live here, one or two lines each. The detailed steps, findings and status for each
item are in [tasks.md](tasks.md). Keep this file short.

5.0.0 is published to npm and Phoenix and Phoenix desktop use it. Nothing below blocks anyone.

- [ ] **Watcher follow ups** - test for the folder rename under a watcher in Windows, watch events in volume GUID
      paths, the missing folder delete event in network shares, paths that cannot be watched natively.
- [ ] **Windows: network shares, volumes and drives** - list the shares of a server, refuse deleting a drive
      root, checks on more Windows versions and real hardware.
- [ ] **Consumers of 5.x** - check `phoenix-pro` and others for `readdir` with `withFileTypes`.
- [ ] **Code health** - legacy SonarCloud findings, lint for `src-node`/`src-electron`/`scripts`, the `@lezer/lr`
      pin, symbolic link tests.
- [ ] **Tests and CI: things to watch** - a few flaky cases seen in CI with mitigations in place, test step
      timeout.
