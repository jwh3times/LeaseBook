### Added

- The merging guide now lists a NuGet advisory published after a pull request's checks ran as a
  known CI red: restore fails with `NU1901` to `NU1904` on any pull request, `.NET` code or not,
  because warnings are errors. The remedy is to land the bump that moves the package to its patched
  version first, then update the other open pull requests. A re-run or a green restore beside a red
  one proves nothing, since on #938 jobs restoring in the same minute disagreed about the advisory
  (#939).
- The Dependabot guide's note on warnings-as-errors now names the NuGet audit warnings and points
  to that entry.
