import { expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));

test("the Arm Host builder copies everything needed to bundle the server version", async () => {
  const dockerfile = await Bun.file(join(root, "Dockerfile.cloudflare-agent")).text();
  const builder = dockerfile.split(/^FROM /m)[1]!;
  const directory = await mkdtemp(join(tmpdir(), "coleo-agent-build-"));
  try {
    // Replay the builder's concrete COPY inputs, rather than building from the
    // full checkout (which would mask missing files in the container).
    for (const line of builder.split("\n")) {
      if (!line.startsWith("COPY ")) continue;
      const parts = line.slice(5).trim().split(/\s+/);
      const destination = parts.pop()!;
      for (const source of parts) {
        const target = join(directory, parts.length > 1 ? join(destination, basename(source)) : destination);
        await mkdir(dirname(target), { recursive: true });
        await cp(join(root, source), target, { recursive: true });
      }
    }
    // Reuse installed dependencies; do not expose the checkout's source files.
    await symlink(join(root, "node_modules"), join(directory, "node_modules"), "dir");
    const build = async () => {
      const child = Bun.spawn([
        process.execPath, "build", "server/src/agent/cloudflare-entry.ts",
        "--target=bun", "--outfile=dist/cloudflare-agent.js",
      ], { cwd: directory, stdout: "pipe", stderr: "pipe" });
      const [code, stdout, stderr] = await Promise.all([
        child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
      ]);
      return { code, output: stdout + stderr };
    };
    const result = await build();
    expect(result.output).not.toContain("Could not resolve");
    expect(result.code).toBe(0);
    expect(await Bun.file(join(directory, "dist/cloudflare-agent.js")).exists()).toBe(true);

    // Verify this fixture catches the exact CI regression.
    await rm(join(directory, "server/package.json"));
    const missingPackage = await build();
    expect(missingPackage.code).not.toBe(0);
    expect(missingPackage.output).toContain('Could not resolve: "../package.json"');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 30_000);
