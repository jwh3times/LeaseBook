### Changed

- CI keeps the two Noto Sans CJK PDF fonts (about 33 MB) between runs in the GitHub Actions cache,
  so a job that sets up .NET no longer downloads them from `raw.githubusercontent.com` on every run.
  Changing a font's pin downloads it once again, and the build still checks every cached copy
  against its pinned hash. The Docker image builds, including the container smoke, and the deploy
  workflows still download them, so an outage there still fails those (#883).
