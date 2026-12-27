import { useCallback, useEffect, useState } from 'react';
import { View, Text, Button, Pressable, FlatList, StyleSheet } from 'react-native';
import { STATUSES } from './queue';
import { fetchConflicts, resolveConflict, describeStatus } from './api';
import type { Conflict } from './api';

type Props = {
  server: string;
  sessionId: string;
  names: Record<string, string>; // enrollment_no -> name, from the saved roster
  onClose: () => void;
};

// Faculty mode: students that two phones disagreed about. The professor decides.
export default function ConflictsScreen({ server, sessionId, names, onClose }: Props) {
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [message, setMessage] = useState('Loading...');

  const load = useCallback(async () => {
    try {
      setMessage('Loading...');
      const all = await fetchConflicts(server, sessionId);
      const open = all.filter((c) => !c.resolved);
      setConflicts(open);
      setMessage(open.length === 0 ? 'No open conflicts' : open.length + ' open conflict(s)');
    } catch (e) {
      setMessage('Could not reach the server');
    }
  }, [server, sessionId]);

  useEffect(() => {
    load();
  }, [load]);

  async function settle(enrollment_no: string, status: string) {
    try {
      await resolveConflict(server, sessionId, enrollment_no, status);
      await load();
    } catch (e) {
      setMessage('Could not save the decision. Try again.');
    }
  }

  return (
    <View style={styles.box}>
      <Text style={styles.title}>Conflicts</Text>
      <Text style={styles.sub}>Session: {sessionId}</Text>
      <Text style={styles.msg}>{message}</Text>
      <Button title="Refresh" onPress={load} />
      <Button title="Close" onPress={onClose} />
      <FlatList
        data={conflicts}
        keyExtractor={(c: Conflict) => c.enrollment_no}
        renderItem={({ item }: { item: Conflict }) => (
          <View style={styles.card}>
            <Text style={styles.name}>{names[item.enrollment_no] ?? 'Unknown name'}</Text>
            <Text>{item.enrollment_no}</Text>
            <Text style={styles.label}>The phones said:</Text>
            {item.claims.map((c) => (
              <Text key={c.device_id}>
                {c.device_id}: {describeStatus(c.status).label}
              </Text>
            ))}
            <Text style={styles.label}>You decide:</Text>
            <View style={styles.buttons}>
              {STATUSES.map((s) => (
                <Pressable
                  key={s.key}
                  style={[styles.pick, { borderColor: s.color }]}
                  onPress={() => settle(item.enrollment_no, s.key)}>
                  <Text style={{ color: s.color }}>{describeStatus(s.key).label}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flex: 1, backgroundColor: 'white', paddingTop: 70, paddingHorizontal: 16, paddingBottom: 40 },
  title: { fontSize: 32, fontWeight: 'bold', textAlign: 'center' },
  sub: { textAlign: 'center', color: '#555' },
  msg: { textAlign: 'center', marginVertical: 8 },
  card: { borderWidth: 1, borderColor: '#ccc', borderRadius: 10, padding: 12, marginTop: 10 },
  name: { fontSize: 16, fontWeight: '600' },
  label: { marginTop: 8, fontWeight: '600' },
  buttons: { flexDirection: 'row', marginTop: 6 },
  pick: { borderWidth: 2, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12, marginRight: 8 },
});