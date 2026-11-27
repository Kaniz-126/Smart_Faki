// Pretend to be an ESP32 terminal or the face service, so the system can be tested before the hardware exists.
// Usage: npm run device -- <DEVICE_ID> <API_KEY> <command> [value]
//   heartbeat                 report online (also shows any pending enrollment command)
//   rfid <UID>                scan a card, e.g. rfid A1B2C3D4
//   finger <templateId>       fingerprint matched slot, e.g. finger 1
//   face <studentId>          face service recognised a student
//   enroll [UID]              finish the pending enrollment command (UID needed for RFID)
import { randomUUID } from 'node:crypto';

const [deviceId, key, command, value] = process.argv.slice(2);
const base = process.env.SERVER_URL || `http://localhost:${process.env.PORT || 5000}`;

async function call(path, body) {
  const res = await fetch(`${base}/api/device/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Device-Id': deviceId, 'X-Device-Key': key },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!json.success) throw new Error(`${res.status} ${json.message}`);
  return json.data;
}

const heartbeat = () =>
  call('heartbeat', { firmwareVersion: 'simulator', modules: { rfid: 'ok', fingerprint: 'ok', tft: 'ok', wifi: 'ok', camera: 'ok' } });

try {
  if (!deviceId || !key || !command) throw new Error('Usage: npm run device -- <DEVICE_ID> <API_KEY> <heartbeat|rfid|finger|face|enroll> [value]');
  let out;
  if (command === 'heartbeat') out = await heartbeat();
  else if (command === 'rfid') out = await call('events', { eventId: randomUUID(), type: 'rfid', rfidUid: value });
  else if (command === 'finger') out = await call('events', { eventId: randomUUID(), type: 'fingerprint', templateId: Number(value) });
  else if (command === 'face') out = await call('events', { eventId: randomUUID(), type: 'face', studentId: value });
  else if (command === 'enroll') {
    const { command: cmd } = await heartbeat();
    if (!cmd) throw new Error('No pending enrollment. Start one from the dashboard first.');
    console.log('Pending:', cmd);
    out = await call('enroll', { commandId: cmd.id, success: true, rfidUid: value, templateId: cmd.templateId });
  } else throw new Error(`Unknown command "${command}"`);
  console.log(JSON.stringify(out, null, 2));
} catch (err) {
  console.error('Error:', err.message);
  process.exitCode = 1;
}
