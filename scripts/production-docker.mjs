import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { productionAzure } from "./production-azure.mjs";
import {
  appEnv,
  certificate,
  databaseReady,
  docker,
  inspect,
  isolated,
  probeImage,
  serveHttps,
} from "./staging-docker.mjs";

const connection = (role) =>
  `Host=db;Database=leasebook;Username=leasebook_${role};Password=dev_${role}_pw;SSL Mode=VerifyFull;Root Certificate=/cert.pem`;

// Production mode, so the host's own guards and MFA enforcement apply.
const production = (role) => [
  "-e",
  "ASPNETCORE_ENVIRONMENT=Production",
  "-e",
  "Jobs__Enabled=false",
  "-e",
  "AllowedHosts=app.test",
  "-e",
  "ConnectionStrings__Default=" + connection(role),
];

// One misconfiguration each, so the candidate's own image fails the way a broken
// release would and the database stays out of it.
const faults = {
  // The host refuses to start.
  startup: ["-e", "Reporting__RequireBlobStorage=true"],
  // The host runs but its database never answers.
  readiness: [
    "-e",
    "ConnectionStrings__Default=" +
      connection("app").replace("Host=db", "Host=db;Port=1"),
  ],
  // The host is ready but serves no web app.
  smoke: ["-e", "ASPNETCORE_WEBROOT=/usr"],
};
// The books break while the release migrates, and its app does not start either.
faults.integrity = faults.startup;

// No setting makes the application expose a private read, so this stands in for one
// that does. It answers every visitor, and is unhealthy as well.
const exposing = `require("node:https").createServer(
  { key: require("node:fs").readFileSync("/key.pem"), cert: require("node:fs").readFileSync("/cert.pem") },
  (request, response) => response.end("{}"),
).listen(8443)`;

// Starting a host may add a key to the ring. Nothing else may change.
const ignored = ["__EFMigrationsHistory", "data_protection_keys"];

// Same isolation as staging-docker.mjs: a new internal bridge, no host ports,
// no external connection strings and no inherited application settings.
export function productionDocker(pair) {
  const name = "lb-promotion-" + randomUUID();
  const containers = [];
  let network, directory, volume, database, app, runtime, azure, planted;

  function create(...args) {
    const id = docker("create", "--network", name, "--pull=never", ...args);
    containers.push(id);
    return id;
  }
  // Every book here is synthetic, so a failed container's output is safe to show.
  function succeeded(id) {
    if (docker("wait", id) === "0") return true;
    console.error(docker("logs", "--tail", "40", id));
    return false;
  }
  function complete(id) {
    docker("cp", join(directory, "cert.pem"), id + ":/cert.pem");
    docker("start", id);
    if (!succeeded(id)) throw new Error("Synthetic job failed: " + id);
    return id;
  }
  // Runs a script beside the release at this container, or beside none.
  function visit(id, ...command) {
    const address = id
      ? inspect(id).NetworkSettings.Networks[name].IPAddress
      : "127.0.0.1";
    const visitor = create(
      "--add-host",
      "app.test:" + (address || "127.0.0.1"),
      "-e",
      "NODE_EXTRA_CA_CERTS=/cert.pem",
      "-e",
      "PROBE_WAIT_SECONDS=5",
      probeImage(),
      "node",
      ...command,
    );
    docker("cp", join(directory, "cert.pem"), visitor + ":/cert.pem");
    docker("cp", "scripts/production-probe.mjs", visitor + ":/probe.mjs");
    docker("start", visitor);
    const status = Number(docker("wait", visitor));
    const output = status ? docker("logs", visitor) : "";
    remove(visitor);
    return { status, stdout: output };
  }
  function startExposed() {
    const id = create(probeImage(), "node", "-e", exposing);
    for (const file of ["key.pem", "cert.pem"])
      docker("cp", join(directory, file), id + ":/" + file);
    docker("start", id);
    return id;
  }
  // One posted line without its counterpart, which no code path can write.
  function breakBooks() {
    sql(`INSERT INTO journal_lines
      SELECT (jsonb_populate_record(l, jsonb_build_object('id', gen_random_uuid()))).*
      FROM journal_lines l ORDER BY l.id LIMIT 1;`);
  }
  function startSweep(image) {
    const id = create(...production("ops"), image, "check-invariants");
    docker("cp", join(directory, "cert.pem"), id + ":/cert.pem");
    docker("start", id);
    return id;
  }
  function remove(id) {
    docker("rm", "-f", id);
    containers.splice(containers.indexOf(id), 1);
  }
  function sql(input) {
    return execFileSync(
      "docker",
      [
        "exec",
        "-i",
        database,
        "psql",
        "-XqAt",
        "-v",
        "ON_ERROR_STOP=1",
        "-U",
        "postgres",
        "-d",
        "leasebook",
      ],
      { input, encoding: "utf8", timeout: 60000, stdio: "pipe" },
    ).trim();
  }
  // Each table's columns, key, append-only standing and the rules that can refuse
  // a write. Only new rules matter, so constraint names are left out.
  function catalog() {
    return JSON.parse(
      sql(
        `SELECT json_object_agg(c.relname, json_build_object(
           'columns', (SELECT json_agg(a.attname ORDER BY a.attname) FROM pg_attribute a
             WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
           'key', (SELECT coalesce(json_agg(a.attname ORDER BY a.attname), '[]') FROM pg_index i
             JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY (i.indkey)
             WHERE i.indrelid = c.oid AND i.indisprimary),
           'appendOnly', NOT has_any_column_privilege('leasebook_app', c.oid, 'UPDATE')
             AND NOT has_table_privilege('leasebook_app', c.oid, 'DELETE'),
           'rules', (SELECT coalesce(json_agg(rule ORDER BY rule), '[]') FROM (
             SELECT pg_get_constraintdef(oid) AS rule FROM pg_constraint
               WHERE conrelid = c.oid AND contype IN ('c', 'f', 'p', 'u', 'x')
             UNION ALL SELECT pg_get_indexdef(indexrelid) FROM pg_index
               WHERE indrelid = c.oid AND indisunique
                 AND NOT EXISTS (SELECT FROM pg_constraint WHERE conindid = indexrelid)
             UNION ALL SELECT attname || ' is required' FROM pg_attribute
               WHERE attrelid = c.oid AND attnum > 0 AND NOT attisdropped
                 AND attnotnull AND NOT atthasdef AND attidentity = ''
             UNION ALL SELECT pg_get_triggerdef(oid) FROM pg_trigger
               WHERE tgrelid = c.oid AND NOT tgisinternal
             UNION ALL SELECT concat_ws(' ', 'policy', permissive, cmd, roles::text, qual, with_check)
               FROM pg_policies WHERE schemaname = 'public' AND tablename = c.relname
             UNION ALL SELECT 'the app may not ' || p FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p
               WHERE NOT has_table_privilege('leasebook_app', c.oid, p)
           ) r)))
         FROM pg_class c
         WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
           AND c.relname NOT IN (${ignored.map((t) => `'${t}'`).join(", ")});`,
      ),
    );
  }

  return {
    async prepare() {
      network = docker("network", "create", "--internal", name);
      if (!isolated(network, name)) return false;
      volume = docker("volume", "create", name);
      directory = certificate("db", "app.test", "stage.test");
      database = create(
        "--network-alias",
        "db",
        "-e",
        "POSTGRES_PASSWORD=" + randomUUID(),
        "postgres:18",
      );
      for (const [from, to] of [
        [join(directory, "cert.pem"), "/tls.crt"],
        [join(directory, "key.pem"), "/tls.key"],
        ["infra/db/bootstrap.sql", "/docker-entrypoint-initdb.d/1.sql"],
        ["scripts/production-tls.sh", "/docker-entrypoint-initdb.d/2.sh"],
      ])
        docker("cp", from, database + ":" + to);
      docker("start", database);
      return databaseReady(database);
    },
    migrate(image) {
      const id = create(
        "-e",
        "LEASEBOOK_REQUIRE_VERIFIED_POSTGRES_TLS=true",
        "-e",
        "ConnectionStrings__Migrations=" + connection("migrator"),
        image,
      );
      docker("cp", join(directory, "cert.pem"), id + ":/cert.pem");
      docker("start", id);
      return id;
    },
    inspect(id) {
      succeeded(id);
      return inspect(id);
    },
    seed(image) {
      for (const org of ["demo", "cutover", "portal"])
        complete(
          create(
            ...appEnv,
            "-v",
            volume + ":/tmp",
            image,
            "seed",
            "--org",
            org,
          ),
        );
    },
    serve(image) {
      if (app) remove(app);
      runtime = image;
      app = serveHttps(
        create,
        directory,
        "app.test",
        image,
        ...production("app"),
      );
      return app;
    },
    // Every column of every table, tied to its row's key, so a rewrite shows even
    // when counts match.
    books() {
      const tables = catalog();
      const selects = Object.entries(tables).map(
        ([table, { columns, key }]) => {
          const digests = columns.map((column) => {
            const row = [...key, column].map((name) => `"${name}"`).join(", ");
            return `md5(coalesce(string_agg(md5(ROW(${row})::text), '' ORDER BY md5(ROW(${row})::text)), ''))`;
          });
          return `SELECT '${table}', count(*), (ARRAY[${digests.join(", ")}])::text FROM public."${table}"`;
        },
      );
      const rows = sql(selects.join("\nUNION ALL\n") + ";").split("\n");
      return Object.fromEntries(
        rows.map((line) => {
          const [table, count, digests] = line.split("|");
          const { columns, appendOnly, rules } = tables[table];
          const values = digests.slice(1, -1).split(",");
          return [
            table,
            {
              appendOnly,
              rules,
              rows: Number(count),
              columns: Object.fromEntries(
                columns.map((column, i) => [column, values[i]]),
              ),
            },
          ];
        }),
      );
    },
    probe() {
      const id = create(
        "-e",
        "NODE_EXTRA_CA_CERTS=/cert.pem",
        probeImage(),
        "node",
        "/probe.mjs",
        "https://app.test:8443",
      );
      docker("cp", "scripts/production-probe.mjs", id + ":/probe.mjs");
      return JSON.parse(docker("logs", complete(id)));
    },
    // The previous release's own journeys, against the schema it did not ship with.
    journeys(image) {
      const id = serveHttps(
        create,
        directory,
        "stage.test",
        image,
        ...appEnv,
        "-v",
        volume + ":/tmp",
      );
      const probe = create(
        "-e",
        "NODE_EXTRA_CA_CERTS=/cert.pem",
        probeImage(),
        "sh",
        "-c",
        "ln -s /seed/cutover-fixture /fixtures && node /scripts/staging-smoke.mjs",
      );
      const source = journeySource(sourceRevision(image));
      execFileSync("docker", ["cp", "-", probe + ":/"], {
        input: source.archive,
        stdio: "pipe",
      });
      complete(probe);
      remove(id);
      return source.commit;
    },
    verify() {
      const checks = this.probe();
      // The ops role cannot write, so this check cannot touch the books.
      complete(create(...production("ops"), runtime, "check-invariants"));
      const serving = inspect(app);
      if (
        serving.State.Status !== "running" ||
        serving.Config.Image !== runtime ||
        serving.RestartCount !== 0
      )
        throw new Error("Unexpected runtime");
      return { revision: serving.Id, checks: [...checks, "invariants"] };
    },
    async release(fault) {
      if (!azure) {
        // From here the deployment script decides what serves.
        remove(app);
        app = undefined;
        azure = productionAzure(
          {
            start: (image, injected) => {
              if (injected === "isolation") return startExposed();
              return serveHttps(
                create,
                directory,
                "revision-" + containers.length + ".test",
                image,
                ...production("app"),
                ...(injected ? faults[injected] : []),
              );
            },
            stop: (id) => docker("stop", id),
            state: (id) => inspect(id)?.State,
            ready: (id) =>
              inspect(id).State.Running &&
              visit(
                id,
                "-e",
                'fetch("https://app.test:8443/api/health/ready").then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))',
              ).status === 0,
            migrate: (image) => {
              const id = this.migrate(image);
              if (planted === "integrity") {
                docker("wait", id);
                breakBooks();
              }
              return id;
            },
            sweep: startSweep,
            probe: (id) => visit(id, "/probe.mjs", "https://app.test:8443"),
          },
          {
            ...pair,
            commits: {
              current: sourceRevision(pair.current.runtime),
              candidate: sourceRevision(pair.candidate.runtime),
            },
          },
        );
        await azure.install();
      }
      planted = fault;
      return azure.release(fault);
    },
    resume() {
      return azure.install();
    },
    cleanup() {
      if (directory) rmSync(directory, { recursive: true, force: true });
      if (containers.length) docker("rm", "-fv", ...containers);
      if (volume) docker("volume", "rm", volume);
      if (network) docker("network", "rm", network);
    },
  };
}

function sourceRevision(image) {
  return docker(
    "image",
    "inspect",
    "--format",
    '{{index .Config.Labels "org.opencontainers.image.revision"}}',
    image,
  );
}

// Releases before v0.52.7 shipped no journeys of their own, so they run today's.
// Any other failure to read them is an error, never a silent substitute.
function journeySource(released) {
  if (!/^[0-9a-f]{40}$/.test(released))
    throw new Error("Previous runtime has no source revision");
  const git = (...args) =>
    execFileSync("git", args, { stdio: "pipe", maxBuffer: 1 << 26 });
  const journeys = "scripts/staging-smoke.mjs";
  const shipped = git("ls-tree", "--name-only", released, "--", journeys);
  const commit = shipped.length
    ? released
    : git("rev-parse", "HEAD").toString().trim();
  return {
    commit,
    archive: git(
      "-c",
      "core.autocrlf=false",
      "archive",
      "--format=tar",
      commit,
      journeys,
      "seed/cutover-fixture",
    ),
  };
}
