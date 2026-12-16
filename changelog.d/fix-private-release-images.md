### Changed

- Staging now deploys two private images directly by digest after one approval. Operators must
  configure the staging environment, grant both workloads read access to the registry pull
  secret and supply `registryUsername` before rollout. The first run defaults to build only.
