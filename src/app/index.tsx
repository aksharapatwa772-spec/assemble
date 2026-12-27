import { useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { View, Text, TextInput, FlatList, Button, Pressable, Modal, StyleSheet } from 'react-native';
import {
  STATUSES,
  activeSession,
  addMark,
  newState,
  normalizeState,
  statusFor,
  syncQueue,
} from '../queue';
import type { Saved, Status } from '../queue';
import ConflictsScreen from '../ConflictsScreen';
import StudentMode from '../StudentMode';

const DEFAULT_SERVER = 'http://192.168.1.27:8000';
// Do NOT rename these keys: the old build saved the queue, roster and counter under them.
const SERVER_KEY = 'assemble_server';
const STATE_KEY = 'assemble_state';
const ROSTER_KEY = 'assemble_roster';

type Student = { enrollment_no: string; name: string; branch: string };

export default function Home() {
  const [mode, setMode] = useState<'faculty' | 'student'>('faculty');
  const [students, setStudents] = useState<Student[]>([]);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const [server, setServer] = useState(DEFAULT_SERVER);
  const [showQueue, setShowQueue] = useState(false);
  const [showConflicts, setShowConflicts] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const stateRef = useRef<Saved | null>(null); // always holds the newest state

  // Every change to the saved state goes through here: memory first, then phone storage.
  function save(next: Saved) {
    stateRef.current = next;
    setSaved(next);
    AsyncStorage.setItem(STATE_KEY, JSON.stringify(next));
  }

  // When the app opens: load everything that was saved on the phone
  useEffect(() => {
    (async () => {
      const sv = await AsyncStorage.getItem(SERVER_KEY);
      if (sv) setServer(sv);

      const r = await AsyncStorage.getItem(ROSTER_KEY);
      if (r) setStudents(JSON.parse(r));

      const s = await AsyncStorage.getItem(STATE_KEY);
      // normalizeState makes data saved by an older build safe to use, and keeps all of it
      const state = normalizeState(s ? JSON.parse(s) : newState());
      stateRef.current = state;
      setSaved(state);
      await AsyncStorage.setItem(STATE_KEY, JSON.stringify(state));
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
    if (!stateRef.current) return;
    save(addMark(stateRef.current, enrollment_no, status));
  }

  function changeSession(text: string) {
    if (!stateRef.current) return;
    save({ ...stateRef.current, sessionId: text });
  }

  async function doSync() {
    if (syncing || !stateRef.current) return;
    setSyncing(true);
    setMessage('Syncing...');
    try {
      await AsyncStorage.setItem(SERVER_KEY, server.trim());
      const res = await syncQueue({
        server,
        getState: () => stateRef.current as Saved,
        save,
      });
      setMessage(
        'Synced ' + res.removed + ' marks' + (res.rejected ? ' (' + res.rejected + ' rejected by the server)' : '')
      );
    } catch (e) {
      setMessage('Could not sync. Your marks are safe on this phone.');
    }
    setSyncing(false);
  }

  const shown = students.filter((s) =>
    (s.name + ' ' + s.enrollment_no).toLowerCase().includes(search.toLowerCase())
  );
  const names = useMemo(() => {
    const map: Record<string, string> = {};
    students.forEach((s) => {
      map[s.enrollment_no] = s.name;
    });
    return map;
  }, [students]);

  return (
    <View style={styles.box}>
      <Text style={styles.title}>Assemble</Text>

      <View style={styles.modes}>
        <Pressable
          style={[styles.mode, mode === 'faculty' && styles.modeOn]}
          onPress={() => setMode('faculty')}>
          <Text style={mode === 'faculty' && styles.white}>Faculty</Text>
        </Pressable>
        <Pressable
          style={[styles.mode, mode === 'student' && styles.modeOn]}
          onPress={() => setMode('student')}>
          <Text style={mode === 'student' && styles.white}>Student</Text>
        </Pressable>
      </View>

      <TextInput
        style={styles.input}
        value={server}
        onChangeText={setServer}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="Server address, e.g. http://192.168.1.27:8000"
      />

      {mode === 'student' ? (
        <StudentMode server={server} />
      ) : (
        <View style={{ flex: 1 }}>
          <Button title="Download roster" onPress={loadRoster} />
          <Button title={syncing ? 'Syncing...' : 'Sync now'} onPress={doSync} disabled={syncing} />
          <Button title="View unsent marks" onPress={() => setShowQueue(true)} />
          <Button title="Conflicts" onPress={() => setShowConflicts(true)} />
          <TextInput
            style={styles.input}
            value={saved ? activeSession(saved) : ''}
            onChangeText={changeSession}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="Session ID, e.g. CSN-103-2027-01-12"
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
            keyExtractor={(s: Student) => s.enrollment_no}
            renderItem={({ item }: { item: Student }) => {
              const st = statusFor(saved, item.enrollment_no);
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
        </View>
      )}

      <Modal visible={showQueue} animationType="slide">
        <View style={styles.modal}>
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

      <Modal visible={showConflicts} animationType="slide">
        {showConflicts ? (
          <ConflictsScreen
            server={server}
            sessionId={saved ? activeSession(saved) : ''}
            names={names}
            onClose={() => setShowConflicts(false)}
          />
        ) : null}
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flex: 1, backgroundColor: 'white', paddingTop: 70, paddingHorizontal: 16, paddingBottom: 100 },
  modal: { flex: 1, backgroundColor: 'white', paddingTop: 70, paddingHorizontal: 16, paddingBottom: 40 },
  title: { fontSize: 32, fontWeight: 'bold', textAlign: 'center' },
  modes: { flexDirection: 'row', justifyContent: 'center', marginVertical: 8 },
  mode: { borderWidth: 1, borderColor: '#999', borderRadius: 8, paddingVertical: 8, paddingHorizontal: 20, marginHorizontal: 4 },
  modeOn: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  msg: { textAlign: 'center', marginVertical: 8 },
  input: { borderWidth: 1, borderColor: '#aaa', borderRadius: 8, padding: 10, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#eee' },
  name: { fontSize: 16, fontWeight: '600' },
  btn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: '#999', alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  white: { color: 'white' },
});