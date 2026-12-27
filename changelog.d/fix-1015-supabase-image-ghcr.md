### Fixed

- `Migrations apply to a blank DB` no longer goes red at random when Amazon's public registry refuses
  its test image: the replay test pulls the same Supabase image, at the same digest, from GHCR. The
  merge guide drops the matching known red (#1015).
