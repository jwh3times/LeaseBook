// Runs the real scripts/deploy-prod.sh against disposable containers, so the
// rehearsal exercises the decisions production will make and not a copy of them.
// It stands in for exactly the `az`, `docker` and `node` commands that script uses.
// It cannot prove how Azure answers them.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const app = "lb-prod-app";
const jobs = { migrate: "lb-prod-migrate", verify: "lb-prod-verify" };
const bash =
  process.platform === "win32"
    ? join(process.env.ProgramFiles, "Git", "bin", "bash.exe")
    : "bash";

const option = (args, name) => args[args.indexOf(name) + 1];

// host: start(image, fault), migrate(image) and sweep(image) each answer with a new
// container's id. stop(id), state(id), ready(id) and probe(id) act on one.
export function productionAzure(host, { current, candidate, commits }) {
  // Local images have only an ID. The script requires GHCR references, so each
  // gets the reference with the same digest.
  const images = new Map();
  const reference = (image, name) => {
    const digest = image.slice(image.lastIndexOf("sha256:"));
    const named = "ghcr.io/jwh3times/" + name + "@" + digest;
    images.set(named, image);
    return named;
  };
  const names = {
    runtime: reference(candidate.runtime, "leasebook"),
    migrator: reference(candidate.migrator, "leasebook-migrator"),
    serving: reference(current.runtime, "leasebook"),
  };
  const executions = new Map();
  const revisions = new Map();
  let active = [];
  let ready, latest, fault, migrated;
  migrated = reference(current.migrator, "leasebook-migrator");

  function deploy(image, change) {
    const name = `${app}--r${revisions.size + 1}`;
    revisions.set(name, { image, id: host.start(images.get(image), change) });
    active.push(name);
    latest = name;
    return name;
  }
  // Single revision mode: the previous one serves until the latest is ready.
  function settle() {
    if (ready === latest || !active.includes(latest)) return;
    if (!host.ready(revisions.get(latest).id)) return;
    ready = latest;
    for (const name of active.filter((name) => name !== ready)) stop(name);
  }
  function stop(name) {
    host.stop(revisions.get(name).id);
    active = active.filter((other) => other !== name);
  }
  const serving = () => (active.includes(ready) ? revisions.get(ready) : null);

  function az(args) {
    const command = args
      .slice(
        0,
        args.findIndex((arg) => arg.startsWith("--")),
      )
      .join(" ");
    const query = args.includes("--query") ? option(args, "--query") : "";
    switch (command) {
      case "account show":
        return "rehearsal";
      case "containerapp show":
        settle();
        return query === "properties.latestReadyRevisionName" ? ready : "true";
      case "containerapp update":
        return deploy(
          option(args, "--image"),
          option(args, "--image") === names.runtime ? fault : undefined,
        );
      case "containerapp revision show":
        return revisions.get(option(args, "--revision")).image;
      case "containerapp revision list":
        settle();
        return active.join("\n");
      case "containerapp revision deactivate":
        return stop(option(args, "--revision")) ?? "";
      case "containerapp job show":
        return "true";
      case "containerapp job execution list":
        return query.includes("startTime") ? migrated : "";
      case "containerapp job start": {
        const image = option(args, "--image");
        const migration = option(args, "--name") === jobs.migrate;
        if (migration) migrated = image;
        const name = `${option(args, "--name")}-${executions.size + 1}`;
        executions.set(name, {
          container: option(args, "--container-name"),
          id: migration
            ? host.migrate(images.get(image))
            : host.sweep(images.get(image)),
        });
        return name;
      }
      case "containerapp job execution show": {
        const { id, container } = executions.get(
          option(args, "--job-execution-name"),
        );
        const { Status, ExitCode } = host.state(id);
        // Azure answers only for the container the query names.
        if (query.includes("detailedStatus"))
          return query.includes(`[?name=='${container}'].code`)
            ? String(ExitCode)
            : "";
        if (Status !== "exited") return "Running";
        return ExitCode === 0 ? "Succeeded" : "Failed";
      }
    }
    throw new Error("Unexpected Azure command: " + command);
  }

  function answer(command, args) {
    if (command === "az") return { status: 0, stdout: az(args) };
    if (command === "docker")
      return {
        status: 0,
        stdout: args[0] === "image" ? commits.current : "",
      };
    if (args.at(-1) !== "https://app.leasebook.io")
      throw new Error("Unexpected probe: " + args.join(" "));
    settle();
    return host.probe(serving()?.id);
  }

  return {
    // The release already in production, or an operator starting it again.
    async install() {
      deploy(names.serving);
      const deadline = Date.now() + 60000;
      for (settle(); !serving(); settle()) {
        if (Date.now() > deadline)
          throw new Error("The serving release did not become ready");
        await new Promise((done) => setTimeout(done, 1000));
      }
    },
    async release(injected) {
      fault = injected;
      const directory = mkdtempSync(join(tmpdir(), "leasebook-azure-"));
      const server = createServer(async (incoming, response) => {
        const chunks = [];
        for await (const chunk of incoming) chunks.push(chunk);
        let result;
        try {
          const { command, args } = JSON.parse(Buffer.concat(chunks));
          result = answer(command, args);
        } catch (error) {
          result = { status: 1, stderr: error.message + "\n" };
        }
        response.end(JSON.stringify(result));
      });
      try {
        await new Promise((done) => server.listen(0, "127.0.0.1", done));
        for (const command of ["az", "docker", "node"])
          writeFileSync(
            join(directory, command),
            `#!/usr/bin/env bash\nexec "$STAND_IN_NODE" "$STAND_IN" ${command} "$@"\n`,
            { mode: 0o700 },
          );
        const { status, stdout } = await run(directory, {
          STAND_IN_PORT: String(server.address().port),
          PROD_RELEASE_CLIENT_ID: "rehearsal",
          RESOURCE_GROUP: "rehearsal",
          APP_NAME: app,
          MIGRATOR_JOB_NAME: jobs.migrate,
          VERIFIER_JOB_NAME: jobs.verify,
          RUNTIME_IMAGE: names.runtime,
          MIGRATOR_IMAGE: names.migrator,
          CURRENT_RUNTIME_IMAGE: names.serving,
          RELEASE_COMMIT: commits.candidate,
          ROLLBACK_PROVEN: "true",
          RESUME_REVISION: "",
        });
        return {
          status,
          outcome: stdout.match(/^Outcome: (.*)$/m)?.[1] ?? "",
          serving: serving() ? images.get(serving().image) : null,
          // Stopped, never removed: what an operator would inspect.
          kept: [...revisions.values()].every(
            ({ id }) => host.state(id) !== undefined,
          ),
        };
      } finally {
        server.closeAllConnections();
        await new Promise((done) => server.close(done));
        rmSync(directory, { recursive: true, force: true });
      }
    },
  };
}

function run(directory, env) {
  return new Promise((done, failed) => {
    const child = spawn(bash, ["scripts/deploy-prod.sh"], {
      cwd: resolve(import.meta.dirname, ".."),
      timeout: 600000,
      stdio: ["ignore", "pipe", "inherit"],
      env: {
        ...process.env,
        PATH: directory + delimiter + process.env.PATH,
        STAND_IN: fileURLToPath(import.meta.url),
        STAND_IN_NODE: process.execPath,
        // A healthy start takes seconds here, and every fault waits this long.
        REVISION_WAIT_SECONDS: "45",
        POLL_SECONDS: "2",
        ...env,
      },
    });
    let stdout = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      process.stderr.write(chunk);
    });
    child.on("error", failed);
    child.on("close", (status) => done({ status, stdout }));
  });
}

// The other side of the stand-in: `az`, `docker` or `node` as the script calls it.
if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  const outgoing = request(
    {
      host: "127.0.0.1",
      port: process.env.STAND_IN_PORT,
      method: "POST",
    },
    async (response) => {
      let body = "";
      for await (const chunk of response) body += chunk;
      const { status, stdout, stderr } = JSON.parse(body);
      if (stdout) console.log(stdout);
      if (stderr) process.stderr.write(stderr);
      process.exitCode = status;
    },
  );
  outgoing.end(JSON.stringify({ command, args }));
}
