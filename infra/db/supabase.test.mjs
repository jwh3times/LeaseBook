// Run from the repo root. All credentials and the certificate belong to this disposable server.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { rehearseDemo } from "./demo-rehearsal.mjs";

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
  // Keep the exception message ahead of the CLI stack trace, even on long scratch paths.
  assert.equal(
    result.status,
    0,
    result.stderr.slice(0, 900) + result.stdout.slice(-900),
  );
  return result.stdout.trim();
}

test("dedicated Supabase bootstrap isolates roles and preserves demo books across hostname rollback", async (t) => {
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
  // Exercise the production CLI with a disposable secret over the verified app connection.
  const email = "operator@example.test";
  const password = "Aa1!" + randomUUID();
  const provision = (
    overrides = {},
    input = password,
    args = [],
    login = email,
  ) => {
    const result = spawnSync(
      "dotnet",
      ["LeaseBook.Web.dll", "provision-demo", "--email", login, ...args],
      {
        encoding: "utf8",
        cwd: join(project, "bin", "Debug", "net10.0"),
        timeout: 60000,
        input: input + "\n",
        env: {
          ...process.env,
          ASPNETCORE_ENVIRONMENT: "Production",
          DOTNET_ENVIRONMENT: "Production",
          ConnectionStrings__Default: connection("app"),
          HostedDemo__ExpectedEndpoint: "127.0.0.1:" + port,
          HostedDemo__ExpectedUser: "leasebook_app",
          ...overrides,
        },
      },
    );
    if (result.error) throw result.error;
    const output = result.stdout + result.stderr;
    if (input) assert.ok(!output.includes(input));
    assert.ok(!output.includes(login));
    return result.status;
  };
  assert.equal(
    provision({ HostedDemo__ExpectedEndpoint: "different:" + port }),
    1,
  );
  assert.equal(provision({ HostedDemo__ExpectedEndpoint: "127.0.0.1:1" }), 1);
  assert.equal(
    provision({ HostedDemo__ExpectedUser: "leasebook_app.other" }),
    1,
  );
  assert.equal(provision({ Auth__EnforceAdminMfa: "false" }), 1);
  assert.equal(
    provision({
      DOTNET_ENVIRONMENT: "Development",
      ASPNETCORE_ENVIRONMENT: "Development",
      Auth__EnforceAdminMfa: "true",
    }),
    1,
  );
  assert.equal(
    provision({
      ConnectionStrings__Default: connection("app").replace(
        "VerifyFull",
        "VerifyCA",
      ),
    }),
    1,
  );
  assert.equal(
    provision({
      ConnectionStrings__Default: connection("migrator"),
      HostedDemo__ExpectedUser: "leasebook_migrator",
    }),
    1,
  );
  assert.equal(provision({}, password, ["--password", "invalid"]), 1);
  assert.equal(provision({}, ""), 1);
  assert.equal(provision({}, "Aa1!" + "x".repeat(19)), 1);
  assert.equal(provision({}, password, [], "invalid-email"), 1);
  assert.equal(provision({}, "a".repeat(40)), 1);
  const inspect = (query) => sql("supabase_admin", query);
  // Force invariant I12 to fail inside the seed transaction on this disposable database.
  inspect(`
    CREATE FUNCTION public.offset_statement() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      NEW.statement_ending_balance := NEW.statement_ending_balance + 0.01;
      RETURN NEW;
    END $$;
    CREATE TRIGGER offset_statement BEFORE INSERT ON public.bank_reconciliations
    FOR EACH ROW EXECUTE FUNCTION public.offset_statement();
  `);
  assert.equal(provision(), 1);
  inspect(
    "DROP TRIGGER offset_statement ON public.bank_reconciliations; DROP FUNCTION public.offset_statement();",
  );
  assert.equal(inspect("SELECT count(*) FROM public.orgs;"), "0");
  assert.equal(inspect("SELECT count(*) FROM public.asp_net_users;"), "0");
  assert.equal(provision(), 0);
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
  const demoId = "01923000-0000-7000-8000-0000000d3110";
  const account = () =>
    client(
      "app",
      `
    SELECT u.email, r.name, u.org_id, u.id
    FROM public.asp_net_users u JOIN public.asp_net_user_roles ur ON ur.user_id=u.id
      JOIN public.asp_net_roles r ON r.id=ur.role_id;
  `,
    );
  const original = account();
  assert.match(
    original,
    /^operator@example\.test\|PMAdmin\|01923000-0000-7000-8000-0000000d3110\|[a-f0-9-]{36}$/,
  );
  const journal = verify(demoId);
  assert.match(journal, /^[1-9]\d*\|/);
  assert.throws(() => cli("seed", "--org", "demo"), /hosted demo/);
  assert.equal(account(), original);
  assert.equal(provision(), 0);
  assert.equal(provision({}, "Aa1!" + randomUUID()), 1);
  assert.equal(provision({}, password, [], "other@example.test"), 1);
  assert.equal(provision(), 0);
  assert.equal(account(), original);
  assert.equal(verify(demoId), journal);
  await rehearseDemo({
    dir,
    cwd: join(project, "bin", "Debug", "net10.0"),
    connection: connection("app"),
    email,
    password,
    demoId,
    client,
    verifyBooks() {
      assert.equal(account(), original);
      assert.equal(verify(demoId), journal);
      assert.ok(
        cli("check-invariants", "--all").includes(
          "check-invariants: all clean across 1 org(s).",
        ),
        "expected one clean demo organization",
      );
    },
  });
  cli("seed", "--org", "cutover");
  assert.equal(provision({}, password, [], "admin@cutover.test"), 1);
  assert.equal(provision(), 1);
  cli("check-invariants", "--all");
  assert.equal(verify(demoId), journal);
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
