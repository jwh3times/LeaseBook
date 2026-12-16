### Fixed

- The runtime and migrator images now include the Supabase root certificate. Demo operators can
  verify the PostgreSQL server by setting `Root Certificate=/app/certs/supabase-root-2021.crt`
  alongside `SSL Mode=VerifyFull` in both connections.
