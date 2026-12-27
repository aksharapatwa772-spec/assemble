// Calls to the server that the Conflicts screen and Student mode need.
// No screens in here, so it can be tested without a phone.

export type Claim = { device_id: string; seq: number; status: string };

export type Conflict = {
  enrollment_no: string;
  resolved: boolean;
  resolution: string | null;
  claims: Claim[];
};

export type StudentRecord = {
  enrollment_no: string;
  sessions: { session_id: string; status: string }[];
};

function clean(server: string): string {
  return server.trim().replace(/\/+$/, '');
}

// All conflicts of one lecture. A lecture the server doesn't know yet has none.
export async function fetchConflicts(
  server: string,
  sessionId: string,
  fetchFn: typeof fetch = fetch
): Promise<Conflict[]> {
  const res = await fetchFn(clean(server) + '/sessions/' + encodeURIComponent(sessionId) + '/conflicts');
  if (res.status === 404) return [];
  if (!res.ok) throw new Error('conflicts failed: ' + res.status);
  const data = (await res.json()) as { conflicts: Conflict[] };
  return data.conflicts;
}

// A person settles a conflict. The decision is final.
export async function resolveConflict(
  server: string,
  sessionId: string,
  enrollment_no: string,
  status: string,
  fetchFn: typeof fetch = fetch
): Promise<void> {
  const url =
    clean(server) +
    '/sessions/' +
    encodeURIComponent(sessionId) +
    '/conflicts/' +
    encodeURIComponent(enrollment_no) +
    '/resolve';
  const res = await fetchFn(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, resolved_by: 'faculty' }),
  });
  if (!res.ok) throw new Error('resolve failed: ' + res.status);
}

// One student's record. null means "no such student".
export async function fetchStudent(
  server: string,
  enrollment_no: string,
  fetchFn: typeof fetch = fetch
): Promise<StudentRecord | null> {
  const res = await fetchFn(clean(server) + '/students/' + encodeURIComponent(enrollment_no) + '/attendance');
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('student record failed: ' + res.status);
  return (await res.json()) as StudentRecord;
}

// How a status is written and coloured. Late is shown as Late, never as present or absent.
export function describeStatus(status: string): { label: string; color: string } {
  switch (status) {
    case 'present':
      return { label: 'Present', color: 'green' };
    case 'absent':
      return { label: 'Absent', color: 'crimson' };
    case 'late':
      return { label: 'Late', color: 'darkorange' };
    case 'unresolved':
      return { label: 'Unresolved (faculty will decide)', color: 'gray' };
    default:
      return { label: status, color: 'gray' };
  }
}