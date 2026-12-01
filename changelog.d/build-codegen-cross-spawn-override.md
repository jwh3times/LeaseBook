### Security

- The API client generator now uses `cross-spawn` 7.1.0, which fixes a critical advisory
  (GHSA-ghv9-86vm-4v8m: command injection on Windows when spawning batch files). The latest
  `@hey-api/openapi-ts` still pins 7.0.6, so an npm override in `web/codegen/package.json` holds
  the patched release until it moves. The generator never spawned a process here, since its
  configuration runs no post-processing commands, and the generated client is unchanged.
