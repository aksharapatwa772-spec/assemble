const express = require('express');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 8000;
const ROSTER_PATH = process.env.ROSTER_PATH || 'roster.csv';

// Read roster.csv and turn each line into an object
const lines = fs.readFileSync(ROSTER_PATH, 'utf8').trim().split('\n');const students = lines.slice(1).map((line) => {
  const [enrollment_no, name, branch] = line.trim().split(',');
  return { enrollment_no, name, branch };
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/roster', (req, res) => {
  res.json({ students });
});

app.listen(PORT, () => {
  console.log('Server running on port', PORT, 'students loaded:', students.length);
});