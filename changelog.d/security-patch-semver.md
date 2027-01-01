### Security

- Pin `semver` to 7.8.6 in the API client generator, whose parent package holds back an older
  release with a moderate-severity denial-of-service advisory. It is a development-only package and
  does not ship in the application.
