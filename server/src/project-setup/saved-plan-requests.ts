import { EventEmitter, once } from "node:events";
import type { Database } from "bun:sqlite";
import { getPendingMessages } from "../db/state";

const wakeups = new WeakMap<Database, EventEmitter>();

function wakeup(db: Database): EventEmitter {
	let events = wakeups.get(db);
	if (!events) {
		events = new EventEmitter();
		wakeups.set(db, events);
	}
	return events;
}

export function notifySavedPlanRequest(db: Database): void {
	wakeup(db).emit("save");
}

export async function nextSavedPlanRequest(db: Database, waitMs: number, signal: AbortSignal): Promise<{
	id: string; contentHash: string;
} | null> {
	const next = () => getPendingMessages(db, "brain", "review_saved_plan", 1)[0];
	let request = next();
	if (!request && waitMs > 0) {
		const until = AbortSignal.any([signal, AbortSignal.timeout(waitMs)]);
		await once(wakeup(db), "save", { signal: until }).catch((error) => {
			if (!until.aborted) throw error;
		});
		if (signal.aborted) return null;
		request = next();
	}
	if (!request) return null;
	const payload = request.payload as { contentHash: string };
	return { id: request.id, contentHash: payload.contentHash };
}
