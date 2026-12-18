### Changed

- The local demo rehearsal now checks fresh MFA sign-in on a separate hostname and verifies
  that the same books and stored statement survive a failed cutover and rollback. Operators can
  also check who can read an issued statement with the read-only database probe.
