const express = require('express');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 8000;
const ROSTER_PATH = process.env.ROSTER_PATH || 'roster.csv';

// ---------------------------------------------------------------- roster
// Read the CSV once at startup and keep it in memory.
const lines = fs
  .readFileSync(ROSTER_PATH, 'utf8')
  .replace(/^\uFEFF/, '') // ignore a BOM if the file has one
  .trim()
  .split(/\r?\n/);
const students = lines.slice(1).map((line) => {
  const [enrollment_no, name, branch] = line.trim().split(',');
  return { enrollment_no, name, branch };
});
const rosterSet = new Set(students.map((s) => s.enrollment_no));

// ---------------------------------------------------------------- storage
// Everything below lives in memory. It is gone when the server stops.
//
// sessions: session_id -> {
//   session_id, course_code, created_at,
//   seen:        Set of "device_id|seq"  (every mark we already stored)
//   byStudent:   Map enrollment_no -> Map device_id -> { seq, status }
//                (each device's FINAL answer: the highest seq wins)
//   resolutions: Map enrollment_no -> { status, resolved_by }
// }
const sessions = new Map();

function nowIso() {
  return new Date().toISOString().replace(/\.\d+Z$/, 'Z');
}

// The ONE place that lists the allowed statuses.
// To add a fourth status later, add it here (and in the app's STATUSES list).
const STATUSES = ['present', 'absent', 'late'];

function isStatus(s) {
  return STATUSES.includes(s);
}

// Work out what the server believes about one student in one session.
function studentState(session, enrollment_no) {
  const perDevice = session.byStudent.get(enrollment_no);
  if (!perDevice) return null;

  const claims = [...perDevice.entries()]
    .map(([device_id, c]) => ({ device_id, seq: c.seq, status: c.status }))
    .sort((a, b) => (a.device_id < b.device_id ? -1 : 1));

  const answers = new Set(claims.map((c) => c.status));
  const disagree = answers.size > 1;
  const resolution = session.resolutions.get(enrollment_no) || null;

  let status;
  if (resolution) status = resolution.status; // a person decided: final
  else if (disagree) status = 'unresolved'; // phones disagree: wait for a person
  else status = claims[0].status;

  return { claims, disagree, resolution, status };
}

function conflictObject(enrollment_no, state) {
  return {
    enrollment_no,
    resolved: !!state.resolution,
    resolution: state.resolution ? state.resolution.status : null,
    claims: state.claims,
  };
}

// ---------------------------------------------------------------- middleware
app.use(express.json({ limit: '5mb' }));

// ---------------------------------------------------------------- endpoints
app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/roster', (req, res) => {
  res.json({ students });
});

app.post('/sessions', (req, res) => {
  const { session_id, course_code } = req.body || {};
  if (typeof session_id !== 'string' || session_id === '') {
    return res.status(400).json({ error: 'session_id is required' });
  }

  let session = sessions.get(session_id);
  let status = 200;
  if (!session) {
    session = {
      session_id,
      course_code: typeof course_code === 'string' ? course_code : '',
      created_at: nowIso(),
      seen: new Set(),
      byStudent: new Map(),
      resolutions: new Map(),
    };
    sessions.set(session_id, session);
    status = 201;
  }
  res.status(status).json({
    session_id: session.session_id,
    course_code: session.course_code,
    created_at: session.created_at,
  });
});

// Returns a text describing the problem, or null if the body is fine.
function checkSyncBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'body must be an object';
  if (typeof body.device_id !== 'string' || body.device_id === '') return 'device_id is required';
  if (typeof body.session_id !== 'string' || body.session_id === '') return 'session_id is required';
  if (!Array.isArray(body.marks)) return 'marks must be a list';
  for (const m of body.marks) {
    if (!m || typeof m !== 'object') return 'every mark must be an object';
    if (!Number.isInteger(m.seq) || m.seq < 1) return 'seq must be an integer >= 1';
    if (typeof m.enrollment_no !== 'string') return 'enrollment_no must be a string';
    if (typeof m.status !== 'string') return 'status must be a string';
    if (m.marked_at !== undefined && typeof m.marked_at !== 'string') return 'marked_at must be a string';
    if (m.marked_by !== undefined && typeof m.marked_by !== 'string') return 'marked_by must be a string';
  }
  return null;
}

app.post('/sync', (req, res) => {
  // 1. Check the WHOLE request first. If anything is wrong, store nothing.
  const problem = checkSyncBody(req.body);
  if (problem) return res.status(400).json({ error: problem });

  const { device_id, session_id, marks } = req.body;
  const session = sessions.get(session_id);
  if (!session) return res.status(404).json({ error: 'unknown session' });

  // 2. Go through the marks one by one.
  const accepted = [];
  const duplicates = [];
  const rejected = [];
  const answered = new Set(); // seqs already answered in this request

  for (const m of marks) {
    if (answered.has(m.seq)) continue; // same seq twice in one batch
    answered.add(m.seq);

    const key = device_id + '|' + m.seq;
    if (session.seen.has(key)) {
      duplicates.push(m.seq); // we already have this exact (device, seq)
      continue;
    }
    if (!isStatus(m.status)) {
      // e.g. "excused": reject this one mark, the rest of the batch still goes through
      rejected.push({ seq: m.seq, reason: 'unknown status' });
      continue;
    }
    if (!rosterSet.has(m.enrollment_no)) {
      rejected.push({ seq: m.seq, reason: 'unknown enrollment_no' });
      continue;
    }

    // New mark: store it.
    session.seen.add(key);
    let perDevice = session.byStudent.get(m.enrollment_no);
    if (!perDevice) {
      perDevice = new Map();
      session.byStudent.set(m.enrollment_no, perDevice);
    }
    const current = perDevice.get(device_id);
    if (!current || m.seq > current.seq) {
      perDevice.set(device_id, { seq: m.seq, status: m.status }); // highest seq wins
    }
    accepted.push(m.seq);
  }

  res.json({ accepted, duplicates, rejected });
});

app.get('/sessions/:id/attendance', (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) return res.status(404).json({ error: 'unknown session' });

  const records = [];
  for (const enrollment_no of [...session.byStudent.keys()].sort()) {
    records.push({ enrollment_no, status: studentState(session, enrollment_no).status });
  }
  res.json({ session_id: session.session_id, records });
});

app.get('/sessions/:id/conflicts', (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) return res.status(404).json({ error: 'unknown session' });

  const conflicts = [];
  for (const enrollment_no of [...session.byStudent.keys()].sort()) {
    const state = studentState(session, enrollment_no);
    if (state.disagree || state.resolution) {
      conflicts.push(conflictObject(enrollment_no, state));
    }
  }
  res.json({ conflicts });
});

app.post('/sessions/:id/conflicts/:enrollment_no/resolve', (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) return res.status(404).json({ error: 'unknown session' });

  const enrollment_no = req.params.enrollment_no;
  const state = studentState(session, enrollment_no);
  if (!state || (!state.disagree && !state.resolution)) {
    return res.status(404).json({ error: 'no conflict for this student' });
  }

  const { status, resolved_by } = req.body || {};
  if (!isStatus(status)) {
    return res.status(400).json({ error: 'status must be one of: ' + STATUSES.join(', ') });
  }

  // A resolution is final: only the first one is kept.
  if (!state.resolution) {
    session.resolutions.set(enrollment_no, {
      status,
      resolved_by: typeof resolved_by === 'string' ? resolved_by : '',
    });
  }
  res.json(conflictObject(enrollment_no, studentState(session, enrollment_no)));
});

app.get('/students/:enrollment_no/attendance', (req, res) => {
  const enrollment_no = req.params.enrollment_no;
  if (!rosterSet.has(enrollment_no)) {
    return res.status(404).json({ error: 'unknown enrollment_no' });
  }
  const result = [];
  for (const session of sessions.values()) {
    const state = studentState(session, enrollment_no);
    if (state) result.push({ session_id: session.session_id, status: state.status });
  }
  res.json({ enrollment_no, sessions: result });
});

// ---------------------------------------------------------------- errors
// A request with broken JSON or a cut-off body ends up here: reply 400.
app.use((err, req, res, next) => {
  if (res.headersSent) return;
  const code = err.status && err.status >= 400 && err.status < 500 ? err.status : 400;
  res.status(code).json({ error: 'bad request' });
});

app.listen(PORT, () => {
  console.log('Server running on port', PORT, 'students loaded:', students.length);
});