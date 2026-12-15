import { afterEach, describe, expect, it } from "bun:test";
import { access, mkdir, mkdtemp, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { DEFAULT_ARM_TEMPLATES, ensureDefaultArmTemplates } from "../default-arm-templates";

describe("default Arm template seeding", () => {
	const roots: string[] = [];

	afterEach(async () => {
		await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
	});

	it("seeds the YAML defaults into a fresh Coleo directory", async () => {
		const root = await mkdtemp(join(tmpdir(), "coleo-default-templates-"));
		roots.push(root);

		const result = await ensureDefaultArmTemplates(root);

		expect(result.created).toHaveLength(Object.keys(DEFAULT_ARM_TEMPLATES).length);
		expect(await readFile(join(root, "templates", "compact.yml"), "utf-8")).toBe(DEFAULT_ARM_TEMPLATES["compact.yml"]);
		expect(await readFile(join(root, "templates", ".defaults-version"), "utf-8")).toBe("1\n");
	});

	it("does not add examples to previously seeded installations", async () => {
		const root = await mkdtemp(join(tmpdir(), "coleo-default-templates-"));
		roots.push(root);
		await mkdir(join(root, "templates"));
		await writeFile(join(root, "templates", ".defaults-version"), "1\n");
		expect((await ensureDefaultArmTemplates(root)).created).toEqual([]);
	});

	it("preserves a custom template on first seed and respects later deletion", async () => {
		const root = await mkdtemp(join(tmpdir(), "coleo-default-templates-"));
		roots.push(root);
		await mkdir(join(root, "templates"));
		const compact = join(root, "templates", "compact.yml");
		await writeFile(compact, "name: Mine\n");
		await ensureDefaultArmTemplates(root);
		expect(await readFile(compact, "utf-8")).toBe("name: Mine\n");

		await unlink(compact);
		expect((await ensureDefaultArmTemplates(root)).created).toEqual([]);
		await expect(access(compact)).rejects.toThrow();
	});
});
