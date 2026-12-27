import { useState } from 'react';
import { View, Text, TextInput, Button, FlatList, StyleSheet } from 'react-native';
import { fetchStudent, describeStatus } from './api';
import type { StudentRecord } from './api';

// Student mode: type your enrollment number, see ONLY your own record.
// The app asks the server for this one student and shows nothing else.
export default function StudentMode({ server }: { server: string }) {
  const [enrollment, setEnrollment] = useState('');
  const [record, setRecord] = useState<StudentRecord | null>(null);
  const [message, setMessage] = useState('');

  async function show() {
    const enr = enrollment.trim();
    if (!enr) return;
    try {
      setMessage('Loading...');
      setRecord(null);
      const rec = await fetchStudent(server, enr);
      if (!rec) {
        setMessage('No student with this enrollment number');
        return;
      }
      setRecord(rec);
      setMessage(rec.sessions.length === 0 ? 'No attendance recorded yet' : '');
    } catch (e) {
      setMessage('Could not reach the server. Your record is kept on the server, so you need a connection.');
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <TextInput
        style={styles.input}
        value={enrollment}
        onChangeText={setEnrollment}
        keyboardType="number-pad"
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="Your enrollment number"
      />
      <Button title="Show my attendance" onPress={show} />
      <Text style={styles.msg}>{message}</Text>
      {record ? <Text style={styles.heading}>Record of {record.enrollment_no}</Text> : null}
      <FlatList
        data={record ? record.sessions : []}
        keyExtractor={(s: { session_id: string; status: string }) => s.session_id}
        renderItem={({ item }: { item: { session_id: string; status: string } }) => {
          const d = describeStatus(item.status);
          return (
            <View style={styles.row}>
              <Text style={{ flex: 1 }}>{item.session_id}</Text>
              <Text style={[styles.badge, { color: d.color }]}>{d.label}</Text>
            </View>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  input: { borderWidth: 1, borderColor: '#aaa', borderRadius: 8, padding: 10, marginVertical: 8 },
  msg: { textAlign: 'center', marginVertical: 8 },
  heading: { fontSize: 18, fontWeight: '600', marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#eee' },
  badge: { fontWeight: '700' },
});
