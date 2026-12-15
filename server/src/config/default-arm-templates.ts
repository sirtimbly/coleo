import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Keep the existing marker: starter examples are for fresh installs only.
const DEFAULT_ARM_TEMPLATES_VERSION = "1";

export const DEFAULT_ARM_TEMPLATE = `name: Compact
description: Use a 64,000-token context budget.

context:
  budget: 64000

# To pin a model, uncomment both lines and use IDs available on your arm host.
# provider: your-provider
# model: your-model
`;

export const DEFAULT_ARM_TEMPLATES = {
	"compact.yml": DEFAULT_ARM_TEMPLATE,
} as const;

export interface DefaultArmTemplateSeedResult {
	created: string[];
	version: string;
}

/**
 * Seed the user-editable Arm templates once for each defaults version.
 * Existing files are never overwritten, and a current marker means a user can
 * intentionally remove a default without it reappearing on every restart.
 */
export async function ensureDefaultArmTemplates(coleoDir: string): Promise<DefaultArmTemplateSeedResult> {
	const templatesDir = join(coleoDir, "templates");
	const markerPath = join(templatesDir, ".defaults-version");
	try {
		if ((await readFile(markerPath, "utf-8")).trim() === DEFAULT_ARM_TEMPLATES_VERSION) {
			return { created: [], version: DEFAULT_ARM_TEMPLATES_VERSION };
		}
	} catch {
		// A fresh or older Coleo state needs the current defaults.
	}

	await mkdir(templatesDir, { recursive: true });
	const created: string[] = [];
	for (const [filename, content] of Object.entries(DEFAULT_ARM_TEMPLATES)) {
		const destination = join(templatesDir, filename);
		try {
			await writeFile(destination, content, { encoding: "utf-8", flag: "wx" });
			created.push(destination);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
		}
	}
	await writeFile(markerPath, `${DEFAULT_ARM_TEMPLATES_VERSION}\n`, "utf-8");
	return { created, version: DEFAULT_ARM_TEMPLATES_VERSION };
}
