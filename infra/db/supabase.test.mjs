// Run from the repo root. All credentials and the certificate belong to this disposable server.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

// Supabase Postgres 17.12.0.006
const image =
  "public.ecr.aws/supabase/postgres@sha256:1fe65f6411963e7aee04b9bbf4dbec784879cf179e447ca54b040454bb01e6a7";

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    timeout: 240000,
    ...options,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, (result.stdout + result.stderr).slice(-1800));
  return result.stdout.trim();
}

test("dedicated Supabase bootstrap isolates database roles on PostgreSQL 17", async (t) => {
  const name = "lb-supabase-" + randomUUID();
  const dir = mkdtempSync(join(tmpdir(), "lb-cert-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cert = join(dir, "server.crt");
  const key = join(dir, "server.key");
  run("openssl", [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-days",
    "1",
    "-subj",
    "/CN=localhost",
    "-addext",
    "subjectAltName=IP:127.0.0.1",
    "-out",
    cert,
    "-keyout",
    key,
  ]);
  const docker = (...args) => run("docker", args);
  const admin = randomUUID();
  run(
    "docker",
    [
      "run",
      "-d",
      "--name",
      name,
      "-p",
      "127.0.0.1::5432",
      "-e",
      "POSTGRES_PASSWORD",
      image,
    ],
    { env: { ...process.env, POSTGRES_PASSWORD: admin } },
  );
  t.after(() => docker("rm", "-fv", name));
  for (let i = 0; i < 60; i++) {
    if (
      spawnSync("docker", [
        "exec",
        name,
        "pg_isready",
        "-h",
        "127.0.0.1",
        "-U",
        "postgres",
      ]).status === 0
    )
      break;
    await delay(1000);
  }

  docker("cp", cert, name + ":/tmp/server.crt");
  docker("cp", key, name + ":/tmp/server.key");
  docker("exec", name, "chown", "postgres", "/tmp/server.key");
  docker("exec", name, "chmod", "600", "/tmp/server.key");
  // Only the TLS fixture needs the local image's superuser.
  const sql = (user, input) =>
    run(
      "docker",
      [
        "exec",
        "-i",
        name,
        "psql",
        "-XqAt",
        "-v",
        "ON_ERROR_STOP=1",
        "-U",
        user,
        "-d",
        "postgres",
      ],
      { input },
    );
  sql(
    "supabase_admin",
    "ALTER SYSTEM SET ssl_cert_file='/tmp/server.crt';\nALTER SYSTEM SET ssl_key_file='/tmp/server.key';\nALTER SYSTEM SET ssl=on;\nSELECT pg_reload_conf();",
  );
  for (let i = 0; i < 20 && sql("postgres", "SHOW ssl;") !== "on"; i++)
    await delay(250);
  assert.equal(sql("postgres", "SHOW ssl;"), "on");
  docker("cp", "infra/db/supabase-bootstrap.sql", name + ":/tmp/bootstrap.sql");
  // Match the three interactive password prompts in the bootstrap.
  const passwords = {
    migrator: randomUUID(),
    app: randomUUID(),
    ops: randomUUID(),
  };
  const bootstrap = (host, user = "postgres", mode = "verify-full") =>
    spawnSync(
      "docker",
      [
        "exec",
        "-i",
        "-e",
        "PGPASSWORD",
        "-e",
        "PGSSLMODE=" + mode,
        "-e",
        "PGSSLROOTCERT=/tmp/server.crt",
        "-e",
        "LEASEBOOK_CONFIRM_USER=" + user,
        "-e",
        "LEASEBOOK_CONFIRM_HOST=" + host,
        name,
        "psql",
        "-Xwq",
        "-h",
        "127.0.0.1",
        "-U",
        "postgres",
        "-d",
        "postgres",
        "-f",
        "/tmp/bootstrap.sql",
      ],
      {
        env: { ...process.env, PGPASSWORD: admin },
        encoding: "utf8",
        input:
          Object.values(passwords)
            .flatMap((p) => [p, p])
            .join("\n") + "\n",
      },
    );
  for (const refused of [
    bootstrap("wrong"),
    bootstrap("127.0.0.1", "postgres.other"),
    bootstrap("127.0.0.1", "postgres", "require"),
  ]) {
    assert.notEqual(refused.status, 0);
    assert.match(refused.stderr, /Unconfirmed Supabase target/);
  }
  // A pre-existing role must abort the transaction, including the first two CREATE ROLEs.
  sql("postgres", "CREATE ROLE leasebook_ops;");
  assert.match(bootstrap("127.0.0.1").stderr, /leasebook_ops.*already exists/);
  assert.equal(
    sql(
      "postgres",
      "SELECT count(*) FROM pg_roles WHERE rolname IN ('leasebook_app','leasebook_migrator');",
    ),
    "0",
  );
  sql("postgres", "DROP ROLE leasebook_ops;");
  const result = bootstrap("127.0.0.1");
  assert.equal(result.status, 0, result.stderr);
  for (const password of Object.values(passwords))
    assert.ok(!(result.stdout + result.stderr).includes(password));
  assert.equal(
    sql(
      "postgres",
      "SELECT pg_get_userbyid(nspowner) FROM pg_namespace WHERE nspname='public';",
    ),
    "leasebook_migrator",
  );
  assert.equal(
    sql(
      "postgres",
      "SELECT pg_get_userbyid(nspowner) FROM pg_namespace WHERE nspname='hangfire';",
    ),
    "leasebook_app",
  );
  assert.equal(
    sql(
      "postgres",
      "SELECT count(*) FROM pg_roles WHERE rolname IN ('leasebook_app','leasebook_ops','leasebook_migrator') AND rolcanlogin AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls);",
    ),
    "3",
  );
  assert.equal(
    sql(
      "postgres",
      "SELECT count(*) FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') AND has_schema_privilege(oid,'public','USAGE');",
    ),
    "0",
  );
  assert.match(bootstrap("127.0.0.1").stderr, /fresh project/);

  const port = docker("port", name, "5432/tcp").split(":").at(-1);
  const connection = (role) =>
    `Host=127.0.0.1;Port=${port};Database=postgres;Username=leasebook_${role};Password=${passwords[role]};SSL Mode=VerifyFull;Root Certificate=${cert}`;
  const project = "src/LeaseBook.Web";
  run(
    "dotnet",
    [
      "ef",
      "database",
      "update",
      "--project",
      project,
      "--context",
      "AppDbContext",
    ],
    {
      env: {
        ...process.env,
        ConnectionStrings__Migrations: connection("migrator"),
      },
    },
  );
  const cli = (...args) =>
    run(
      "dotnet",
      [
        "run",
        "--no-build",
        "--no-launch-profile",
        "--project",
        project,
        "--",
        ...args,
      ],
      {
        env: {
          ...process.env,
          ASPNETCORE_ENVIRONMENT: "Development",
          ConnectionStrings__Default: connection("app"),
        },
      },
    );
  cli("seed", "--org", "demo");
  cli("seed", "--org", "cutover");
  cli("check-invariants", "--all");
  docker("cp", "infra/db/verify.sql", name + ":/tmp/verify.sql");
  const client = (role, input, org = "") =>
    run(
      "docker",
      [
        "exec",
        "-i",
        "-e",
        "PGPASSWORD",
        "-e",
        "PGSSLMODE=verify-full",
        "-e",
        "PGSSLROOTCERT=/tmp/server.crt",
        "-e",
        "LEASEBOOK_ORG_ID=" + org,
        name,
        "psql",
        "-XwqAt",
        "-v",
        "ON_ERROR_STOP=1",
        "-h",
        "127.0.0.1",
        "-U",
        "leasebook_" + role,
        "-d",
        "postgres",
      ],
      {
        input,
        env: {
          ...process.env,
          PGPASSWORD: passwords[role],
        },
      },
    );
  const verify = (org) =>
    client("ops", "\\i /tmp/verify.sql\n", org).split("\n").at(-1);
  assert.match(verify("01923000-0000-7000-8000-0000000d3110"), /^[1-9]\d*\|/);
  assert.equal(verify("01923000-0000-7000-8000-0000000c7700"), "0|");
  assert.equal(
    client("app", "SELECT count(*) FROM public.journal_entries;"),
    "0",
  );
  docker("cp", "infra/db/supabase-verify.sql", name + ":/tmp/check.sql");
  const check = () => client("ops", "\\i /tmp/check.sql\n");
  check();
  client("migrator", "GRANT CREATE ON SCHEMA public TO leasebook_app;");
  assert.throws(check, /schema privileges/);
  client("migrator", "REVOKE CREATE ON SCHEMA public FROM leasebook_app;");
  client(
    "migrator",
    "GRANT UPDATE (id) ON public.journal_entries TO leasebook_ops;",
  );
  assert.throws(check, /read-only/);
  client(
    "migrator",
    "REVOKE UPDATE (id) ON public.journal_entries FROM leasebook_ops;",
  );
  client("migrator", "GRANT INSERT ON public.journal_lines TO leasebook_ops;");
  assert.throws(check, /read-only/);
  client(
    "migrator",
    "REVOKE INSERT ON public.journal_lines FROM leasebook_ops; ALTER TABLE public.journal_lines NO FORCE ROW LEVEL SECURITY;",
  );
  assert.throws(check, /forced row security/);
  client(
    "migrator",
    "ALTER TABLE public.journal_lines FORCE ROW LEVEL SECURITY;",
  );
  client("migrator", "GRANT UPDATE ON public.journal_lines TO leasebook_app;");
  assert.throws(check, /append-only/);
  client(
    "migrator",
    "REVOKE UPDATE ON public.journal_lines FROM leasebook_app; DROP POLICY journal_lines_persona ON public.journal_lines;",
  );
  assert.throws(check, /persona/);
});
