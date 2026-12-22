import { useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { View, Text, TextInput, FlatList, Button, Pressable, Modal, StyleSheet } from 'react-native';

const DEFAULT_SERVER = 'http://192.168.1.27:8000';
// Do NOT rename these keys: the old build saved the queue, roster and counter under them.
const SERVER_KEY = 'assemble_server';
const STATE_KEY = 'assemble_state';
const ROSTER_KEY = 'assemble_roster';

// The ONE place that lists the statuses. Add a line here and a new button appears.
const STATUSES = [
  { key: 'present', label: 'P', color: 'green' },
  { key: 'absent', label: 'A', color: 'crimson' },
  { key: 'late', label: 'L', color: 'darkorange' },
] as const;
type Status = (typeof STATUSES)[number]['key'];

type Student = { enrollment_no: string; name: string; branch: string };
type Mark = {
  seq: number;
  enrollment_no: string;
  status: Status;
  marked_at: string;
  marked_by: string;
};
type Saved = { deviceId: string; seq: number; marks: Mark[] };

export default function Home() {
  const [students, setStudents] = useState<Student[]>([]);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const [server, setServer] = useState(DEFAULT_SERVER);
  const [showQueue, setShowQueue] = useState(false);
  const stateRef = useRef<Saved | null>(null); // always holds the newest state

  // When the app opens: load everything that was saved on the phone
  useEffect(() => {
    (async () => {
      const sv = await AsyncStorage.getItem(SERVER_KEY);
      if (sv) setServer(sv);

      const r = await AsyncStorage.getItem(ROSTER_KEY);
      if (r) setStudents(JSON.parse(r));

      const s = await AsyncStorage.getItem(STATE_KEY);
      let state: Saved;
      if (s) {
        state = JSON.parse(s);
        // Safety: the counter must never be lower than any mark already in the queue
        state.seq = Math.max(state.seq, ...state.marks.map((m) => m.seq));
      } else {
        state = { deviceId: 'phone-' + Math.random().toString(36).slice(2, 10), seq: 0, marks: [] };
        await AsyncStorage.setItem(STATE_KEY, JSON.stringify(state));
      }
      stateRef.current = state;
      setSaved(state);
    })();
  }, []);

  async function loadRoster() {
    try {
      setMessage('Loading...');
      await AsyncStorage.setItem(SERVER_KEY, server.trim());
      const res = await fetch(server.trim() + '/roster');
      const data = await res.json();
      await AsyncStorage.setItem(ROSTER_KEY, JSON.stringify(data.students));
      setStudents(data.students);
      setMessage('Loaded ' + data.students.length + ' students');
    } catch (e) {
      setMessage('Could not reach the server');
    }
  }

  function mark(enrollment_no: string, status: Status) {
    const cur = stateRef.current;
    if (!cur) return;
    const seq = cur.seq + 1; // next number, never reused
    const next: Saved = {
      ...cur,
      seq,
      marks: [
        ...cur.marks,
        { seq, enrollment_no, status, marked_at: new Date().toISOString(), marked_by: 'faculty' },
      ],
    };
    stateRef.current = next; // update right away so a quick second tap gets a new seq
    setSaved(next);
    AsyncStorage.setItem(STATE_KEY, JSON.stringify(next)); // save to phone storage
  }

  // latest status of each student, from the marks (later marks win)
  const statusOf = useMemo(() => {
    const map: Record<string, string> = {};
    (saved?.marks ?? []).forEach((m) => { map[m.enrollment_no] = m.status; });
    return map;
  }, [saved]);

  const shown = students.filter((s) =>
    (s.name + ' ' + s.enrollment_no).toLowerCase().includes(search.toLowerCase())
  );

  return (
    <View style={styles.box}>
      <Text style={styles.title}>Assemble</Text>
      <Button title="Download roster" onPress={loadRoster} />
      <Button title="View unsent marks" onPress={() => setShowQueue(true)} />
      <TextInput
        style={styles.input}
        value={server}
        onChangeText={setServer}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="Server address, e.g. http://192.168.1.27:8000"
      />
      <Text style={styles.msg}>
        {message}  ·  Students: {students.length}  ·  Unsent marks: {saved?.marks.length ?? 0}
      </Text>
      <TextInput
        style={styles.input}
        placeholder="Search name or enrollment no"
        value={search}
        onChangeText={setSearch}
      />
      <FlatList
        data={shown}
        keyExtractor={(s) => s.enrollment_no}
        renderItem={({ item }) => {
          const st = statusOf[item.enrollment_no];
          return (
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{item.name}</Text>
                <Text>{item.enrollment_no} · {item.branch}</Text>
              </View>
              {STATUSES.map((s) => (
                <Pressable
                  key={s.key}
                  style={[styles.btn, st === s.key && { backgroundColor: s.color, borderColor: s.color }]}
                  onPress={() => mark(item.enrollment_no, s.key)}>
                  <Text style={st === s.key && styles.white}>{s.label}</Text>
                </Pressable>
              ))}
            </View>
          );
        }}
      />

      <Modal visible={showQueue} animationType="slide">
        <View style={styles.box}>
          <Text style={styles.title}>Unsent marks</Text>
          <Text style={styles.msg}>{saved?.marks.length ?? 0} waiting to sync</Text>
          <Button title="Close" onPress={() => setShowQueue(false)} />
          <FlatList
            data={[...(saved?.marks ?? [])].reverse()}
            keyExtractor={(m) => String(m.seq)}
            renderItem={({ item }) => (
              <View style={styles.row}>
                <Text>#{item.seq} · {item.enrollment_no} · {item.status}</Text>
              </View>
            )}
          />
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flex: 1, backgroundColor: 'white', paddingTop: 70, paddingHorizontal: 16, paddingBottom: 100 },
  title: { fontSize: 32, fontWeight: 'bold', textAlign: 'center' },
  msg: { textAlign: 'center', marginVertical: 8 },
  input: { borderWidth: 1, borderColor: '#aaa', borderRadius: 8, padding: 10, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#eee' },
  name: { fontSize: 16, fontWeight: '600' },
  btn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: '#999', alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  white: { color: 'white' },
});