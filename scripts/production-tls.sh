# Sourced by the disposable database's first start (production-docker.mjs).
# PostgreSQL refuses a key that other users can read.
cp /tls.crt "$PGDATA/server.crt"
install -m 600 /tls.key "$PGDATA/server.key"
echo "ssl = on" >> "$PGDATA/postgresql.conf"
