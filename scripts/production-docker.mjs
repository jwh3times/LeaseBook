import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { join } from "node:path";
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

// Starting a host may add a key to the ring. Nothing else may change.
const ignored = ["__EFMigrationsHistory", "data_protection_keys"];

// Same isolation as staging-docker.mjs: a new internal bridge, no host ports,
// no external connection strings and no inherited application settings.
export function productionDocker() {
  const name = "lb-promotion-" + randomUUID();
  const containers = [];
  let network, directory, volume, database, app, runtime;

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
  function columns() {
    return JSON.parse(
      sql(
        `SELECT json_object_agg(relname, cols) FROM (
           SELECT c.relname, json_agg(a.attname ORDER BY a.attname) AS cols
           FROM pg_class c
           JOIN pg_attribute a ON a.attrelid = c.oid
           WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
             AND a.attnum > 0 AND NOT a.attisdropped
             AND c.relname NOT IN (${ignored.map((t) => `'${t}'`).join(", ")})
           GROUP BY c.relname) t;`,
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
    // Content of every existing table, so a rewrite shows even when counts match.
    books(baseline) {
      const actual = columns();
      const wanted = baseline ?? actual;
      const selects = Object.entries(wanted).map(([table, entry]) => {
        const names = Array.isArray(entry) ? entry : entry.columns;
        for (const column of names)
          if (!actual[table]?.includes(column))
            throw new Error("Migration removed " + table + "." + column);
        const row = names.map((column) => `"${column}"`).join(", ");
        return `SELECT '${table}', count(*), md5(coalesce(string_agg(h, '' ORDER BY h), ''))
          FROM (SELECT md5(ROW(${row})::text) AS h FROM public."${table}") t`;
      });
      const rows = sql(selects.join("\nUNION ALL\n") + ";").split("\n");
      return Object.fromEntries(
        rows.map((line) => {
          const [table, count, digest] = line.split("|");
          const entry = wanted[table];
          return [
            table,
            {
              columns: Array.isArray(entry) ? entry : entry.columns,
              rows: Number(count),
              digest,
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
      const commit = docker(
        "image",
        "inspect",
        "--format",
        '{{index .Config.Labels "org.opencontainers.image.revision"}}',
        image,
      );
      execFileSync("docker", ["cp", "-", probe + ":/"], {
        input: journeySource(commit),
        stdio: "pipe",
      });
      complete(probe);
      remove(id);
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
    cleanup() {
      if (directory) rmSync(directory, { recursive: true, force: true });
      if (containers.length) docker("rm", "-fv", ...containers);
      if (volume) docker("volume", "rm", volume);
      if (network) docker("network", "rm", network);
    },
  };
}

function journeySource(commit) {
  if (!/^[0-9a-f]{40}$/.test(commit))
    throw new Error("Previous runtime has no source revision");
  const archive = (revision) =>
    execFileSync(
      "git",
      [
        "-c",
        "core.autocrlf=false",
        "archive",
        "--format=tar",
        revision,
        "scripts/staging-smoke.mjs",
        "seed/cutover-fixture",
      ],
      { stdio: "pipe", maxBuffer: 1 << 26 },
    );
  try {
    return archive(commit);
  } catch {
    // Releases before v0.52.7 shipped no journeys of their own.
    return archive("HEAD");
  }
}
