// All the "what is in the queue and how does it get to the server" logic.
// It has no screens in it, so it can be tested without a phone.

// The ONE place that lists the statuses. Add a line here and a new button appears.
export const STATUSES = [
  { key: 'present', label: 'P', color: 'green' },
  { key: 'absent', label: 'A', color: 'crimson' },
  { key: 'late', label: 'L', color: 'darkorange' },
] as const;
export type Status = (typeof STATUSES)[number]['key'];

export type Mark = {
  seq: number;
  enrollment_no: string;
  status: Status;
  marked_at: string;
  marked_by: string;
  session_id?: string; // marks from the older build don't have this
};

// Everything that is saved on the phone under one key.
export type Saved = {
  deviceId: string;
  seq: number; // last number used. The next mark gets seq + 1
  marks: Mark[]; // the queue of unsent marks
  sessionId?: string; // the lecture we are marking right now
  latest?: Record<string, Status>; // "session|student" -> last status, so buttons stay coloured after a sync
};

export function todaySessionId(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `CLASS-${y}-${m}-${d}`;
}

export function activeSession(state: Saved, now: Date = new Date()): string {
  return state.sessionId || todaySessionId(now);
}

export function newState(): Saved {
  return { deviceId: 'phone-' + Math.random().toString(36).slice(2, 10), seq: 0, marks: [] };
}

// Make a state saved by an OLDER build safe to use. Nothing is thrown away.
export function normalizeState(raw: Saved, now: Date = new Date()): Saved {
  const sessionId = raw.sessionId || todaySessionId(now);
  const marks = raw.marks.map((m) => ({ ...m, session_id: m.session_id || sessionId }));
  // The counter can never be lower than a number already used in the queue.
  const seq = Math.max(raw.seq, ...marks.map((m) => m.seq));
  const latest: Record<string, Status> = { ...(raw.latest ?? {}) };
  if (!raw.latest) {
    for (const m of marks) latest[`${m.session_id}|${m.enrollment_no}`] = m.status;
  }
  return { ...raw, sessionId, marks, seq, latest };
}

// One tap = one new mark with the next seq.
export function addMark(state: Saved, enrollment_no: string, status: Status, now: Date = new Date()): Saved {
  const sessionId = activeSession(state, now);
  const seq = state.seq + 1;
  const mark: Mark = {
    seq,
    enrollment_no,
    status,
    marked_at: now.toISOString().replace(/\.\d+Z$/, 'Z'),
    marked_by: 'faculty',
    session_id: sessionId,
  };
  return {
    ...state,
    seq,
    sessionId,
    marks: [...state.marks, mark],
    latest: { ...(state.latest ?? {}), [`${sessionId}|${enrollment_no}`]: status },
  };
}

export function statusFor(state: Saved | null, enrollment_no: string): Status | undefined {
  if (!state) return undefined;
  return state.latest?.[`${activeSession(state)}|${enrollment_no}`];
}

export type SyncResult = { removed: number; rejected: number };

type SyncReply = {
  accepted: number[];
  duplicates: number[];
  rejected: { seq: number; reason: string }[];
};

// Send the queue to the server.
// A mark leaves the queue ONLY after the server's reply says it is accepted,
// a duplicate, or rejected. If anything fails before that, the queue is untouched.
export async function syncQueue(opts: {
  server: string;
  getState: () => Saved;
  save: (s: Saved) => void;
  fetchFn?: typeof fetch;
}): Promise<SyncResult> {
  const send = opts.fetchFn ?? fetch;
  const base = opts.server.trim().replace(/\/+$/, '');
  const start = opts.getState();
  const fallback = activeSession(start);
  const sessionOf = (m: Mark) => m.session_id || fallback;
  const json = { 'Content-Type': 'application/json' };

  let removed = 0;
  let rejected = 0;
  for (const sid of [...new Set(start.marks.map(sessionOf))]) {
    const batch = start.marks.filter((m) => sessionOf(m) === sid);

    // 1. Register the lecture with the server (safe to repeat)
    const r1 = await send(base + '/sessions', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ session_id: sid, course_code: sid }),
    });
    if (!r1.ok) throw new Error('could not register session: ' + r1.status);

    // 2. Upload this lecture's marks
    const marks = batch.map((m) => ({
      seq: m.seq,
      enrollment_no: m.enrollment_no,
      status: m.status,
      marked_at: m.marked_at,
      marked_by: m.marked_by,
    }));
    const r2 = await send(base + '/sync', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ device_id: start.deviceId, session_id: sid, marks }),
    });
    if (!r2.ok) throw new Error('sync failed: ' + r2.status);
    const reply = (await r2.json()) as SyncReply;

    // 3. The server has answered. Only now remove those marks from the queue.
    //    Use the NEWEST state: the professor may have tapped while we were waiting.
    const handled = new Set<number>([
      ...reply.accepted,
      ...reply.duplicates,
      ...reply.rejected.map((x) => x.seq),
    ]);
    const cur = opts.getState();
    const left = cur.marks.filter((m) => !(sessionOf(m) === sid && handled.has(m.seq)));
    opts.save({ ...cur, marks: left });
    removed += cur.marks.length - left.length;
    rejected += reply.rejected.length;
  }
  return { removed, rejected };
}