import { z } from "zod";

interface PhaseInsertion {
	heading: string;
	offset: number;
	needsHeading: boolean;
}

// Only extend the trailing, unplanned phases after a completed checklist.
// Existing pending work still goes through the dependency-ordering formatter.
export function findUnplannedPhases(source: string): PhaseInsertion[] {
	const targets: PhaseInsertion[] = [];
	let phase: PhaseInsertion | undefined;
	let inDeliverables = false;
	let completed = false;
	let hasCompletedPhase = false;
	let fence = "";
	const finishPhase = (end: number) => {
		if (!phase) return;
		if (completed) {
			hasCompletedPhase = true;
			targets.length = 0;
		} else if (hasCompletedPhase) {
			if (phase.needsHeading) phase.offset = end;
			targets.push(phase);
		}
	};
	for (const match of source.matchAll(/[^\n]+\n?|\n/g)) {
		const line = match[0].trimEnd();
		const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
		if (fence) {
			if (marker?.startsWith(fence) && line.trim() === marker) fence = "";
			continue;
		}
		if (marker) {
			fence = marker;
			continue;
		}
		if (/^#{1,2}[ \t]+/.test(line)) {
			finishPhase(match.index);
			const heading = /^##[ \t]+(Phase[ \t]+\d+(?:\.\d+)?(?:[ \t]*:.*)?)[ \t]*$/i.exec(line)?.[1];
			phase = heading ? { heading, offset: 0, needsHeading: true } : undefined;
			inDeliverables = false;
			completed = false;
		} else if (/^###[ \t]+/.test(line)) {
			inDeliverables = /^###[ \t]+(?:Tasks|Deliverables)$/i.test(line);
			if (phase && inDeliverables) {
				phase.offset = match.index + match[0].length;
				phase.needsHeading = false;
			}
		} else if (/^-\s+\[ \]\s+\S/.test(line)) {
			return [];
		} else if (phase && inDeliverables && /^-\s+\[x\]\s+\S/i.test(line)) {
			completed = true;
		}
	}
	if (fence) return [];
	finishPhase(source.length);
	return targets;
}

const responseSchema = z.object({
	phases: z.array(z.object({ heading: z.string(), tasks: z.array(z.string()) }).strict()),
}).strict();

export const phaseDeliverablesSchema = { name: "phase_deliverables", schema: z.toJSONSchema(responseSchema) };

export function insertPhaseDeliverables(source: string, targets: PhaseInsertion[], answer: string): string {
	let parsed: unknown;
	try { parsed = JSON.parse(answer); } catch { throw new Error("Plan formatter returned invalid phase deliverables JSON"); }
	const result = responseSchema.safeParse(parsed);
	if (!result.success || result.data.phases.length !== targets.length) {
		throw new Error("Plan formatter did not return deliverables for each unfinished phase");
	}

	const newline = source.includes("\r\n") ? "\r\n" : "\n";
	let text = "";
	let cursor = 0;
	for (const [index, target] of targets.entries()) {
		const entry = result.data.phases[index]!;
		const tasks = entry.tasks.map(task => task.trim());
		if (entry.heading !== target.heading || tasks.length === 0 || new Set(tasks).size !== tasks.length
			|| tasks.some(task => !task || /[\r\n]|<!--|^[-*+]\s+\[[ xX]\]/.test(task))) {
			throw new Error(`Plan formatter returned invalid deliverables for ${target.heading}`);
		}

		text += source.slice(cursor, target.offset);
		if (!text.endsWith(newline)) text += newline;
		if (!text.endsWith(newline + newline)) text += newline;
		if (target.needsHeading) text += "### Deliverables" + newline + newline;
		text += tasks.map(task => "- [ ] " + task).join(newline) + newline;
		cursor = target.offset;
		if (cursor < source.length && !source.startsWith(newline, cursor)) text += newline;
	}
	return text + source.slice(cursor);
}
