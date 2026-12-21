import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, chmodSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const appEnv = [
  "-e",
  "ASPNETCORE_ENVIRONMENT=Development",
  "-e",
  "Jobs__Enabled=false",
  "-e",
  "ConnectionStrings__Default=Host=db;Database=leasebook;Username=leasebook_app;Password=dev_app_pw",
];

function docker(...args) {
  return execFileSync("docker", args, {
    encoding: "utf8",
    timeout: 120000,
    killSignal: "SIGKILL",
  }).trim();
}

function inspect(id) {
  return JSON.parse(docker("container", "inspect", id))[0];
}

// All application work runs on a new internal bridge. No host ports, external
// connection strings, Docker socket mounts or inherited application settings.
export function stagingDocker(env) {
  const name = "lb-rehearsal-" + randomUUID();
  const containers = [];
  let network, directory, volume, app, probeImage;
  function create(...args) {
    const id = docker("create", "--network", name, "--pull=never", ...args);
    containers.push(id);
    return id;
  }
  function complete(id) {
    docker("start", id);
    if (docker("wait", id) !== "0")
      throw new Error("Synthetic job failed: " + id);
  }
  return {
    record() {
      const read = (path) =>
        JSON.parse(readFileSync(join(env.RUNNER_TEMP, path), "utf8"));
      const digest = read("record-build.json")["containerimage.digest"];
      return {
        ...read("record/pair.json"),
        pair: "ghcr.io/jwh3times/leasebook-releases@" + digest,
      };
    },
    async prepare() {
      probeImage = readFileSync("Dockerfile", "utf8").match(
        /^FROM (node:[\w.-]+@sha256:[a-f0-9]{64}) AS web$/m,
      )?.[1];
      if (!probeImage) throw new Error("Missing pinned probe image");
      if (env.GITHUB_SHA) {
        docker("pull", "postgres:18");
        docker("pull", probeImage);
        for (const image of [env.RUNTIME_IMAGE, env.MIGRATOR_IMAGE]) {
          if (
            docker(
              "image",
              "inspect",
              "--format",
              '{{index .Config.Labels "org.opencontainers.image.revision"}}',
              image,
            ) !== env.GITHUB_SHA
          )
            throw new Error("Candidate revision mismatch");
        }
      }
      network = docker("network", "create", "--internal", name);
      const bridge = JSON.parse(docker("network", "inspect", network))[0];
      if (
        bridge.Internal !== true ||
        bridge.Name !== name ||
        bridge.Id !== network
      )
        return false;
      volume = docker("volume", "create", name);
      const db = create(
        "--network-alias",
        "db",
        "-e",
        "POSTGRES_PASSWORD=" + randomUUID(),
        "postgres:18",
      );
      docker(
        "cp",
        "infra/db/bootstrap.sql",
        db + ":/docker-entrypoint-initdb.d/bootstrap.sql",
      );
      docker("start", db);
      for (let i = 0; i < 60; i++) {
        try {
          docker("exec", db, "pg_isready", "-h", "127.0.0.1", "-U", "postgres");
          return true;
        } catch {
          await delay(1000);
        }
      }
      throw new Error("Synthetic database not ready");
    },
    migrate(image) {
      const id = create(
        "-e",
        "ConnectionStrings__Migrations=Host=db;Database=leasebook;Username=leasebook_migrator;Password=dev_migrator_pw",
        image,
      );
      docker("start", id);
      return id;
    },
    inspect(id) {
      if (docker("wait", id) !== "0")
        throw new Error("Migration failed: " + id);
      return inspect(id);
    },
    rollout(image) {
      // Portal seeding issues real statement artifacts. Only its isolated
      // volume crosses the boundary into the serving process.
      const storage = ["-v", volume + ":/tmp"];
      for (const org of ["demo", "cutover", "portal"]) {
        complete(create(...appEnv, ...storage, image, "seed", "--org", org));
      }
      directory = mkdtempSync(join(tmpdir(), "leasebook-cert-"));
      execFileSync(
        "openssl",
        [
          "req",
          "-x509",
          "-newkey",
          "rsa:2048",
          "-nodes",
          "-days",
          "1",
          "-subj",
          "/CN=stage.test",
          "-addext",
          "subjectAltName=DNS:stage.test",
          "-keyout",
          "key.pem",
          "-out",
          "cert.pem",
        ],
        { cwd: directory, stdio: "pipe" },
      );
      const key = join(directory, "key.pem");
      chmodSync(key, 0o644);
      app = create(
        ...appEnv,
        ...storage,
        "--network-alias",
        "stage.test",
        "-e",
        "ASPNETCORE_URLS=https://+:8443",
        "-e",
        "ASPNETCORE_Kestrel__Certificates__Default__Path=/cert.pem",
        "-e",
        "ASPNETCORE_Kestrel__Certificates__Default__KeyPath=/key.pem",
        image,
      );
      docker("cp", key, app + ":/key.pem");
      docker("cp", join(directory, "cert.pem"), app + ":/cert.pem");
      docker("start", app);
      return app;
    },
    smoke() {
      const probe = create(
        "-e",
        "NODE_EXTRA_CA_CERTS=/cert.pem",
        probeImage,
        "node",
        "/probe.mjs",
      );
      docker("cp", join(directory, "cert.pem"), probe + ":/cert.pem");
      docker("cp", "scripts/staging-smoke.mjs", probe + ":/probe.mjs");
      docker("cp", "seed/cutover-fixture", probe + ":/fixtures");
      const logs = () => docker("logs", probe);
      try {
        complete(probe);
      } catch (error) {
        logs();
        throw error;
      }
      const checks = JSON.parse(logs());
      complete(
        create(...appEnv, env.RUNTIME_IMAGE, "check-invariants", "--all"),
      );
      const serving = inspect(app);
      if (
        serving.State.Status !== "running" ||
        serving.Config.Image !== env.RUNTIME_IMAGE ||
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
