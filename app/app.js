// Phase 1: a passcode box and one ping round trip. Nothing else.
import { callApi, getPasscode, setPasscode, clearPasscode } from './store.js';

const form = document.getElementById('passcode-form');
const input = document.getElementById('passcode');
const status = document.getElementById('status');
const forget = document.getElementById('forget');

function show(message, kind) {
  status.textContent = message;
  status.dataset.kind = kind;
}

async function ping(passcode) {
  show('Checking…', 'info');
  try {
    const res = await callApi('ping', { passcode });
    if (res.ok) {
      setPasscode(passcode);
      show(`Connected. Role: ${res.role}`, 'ok');
      forget.hidden = false;
    } else {
      show(res.message || 'Rejected.', 'error');
    }
  } catch (err) {
    show(`Could not reach the server. ${err.message}`, 'error');
  }
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const passcode = input.value.trim();
  if (passcode) ping(passcode);
});

forget.addEventListener('click', () => {
  clearPasscode();
  input.value = '';
  forget.hidden = true;
  show('Passcode forgotten on this device.', 'info');
});

const cached = getPasscode();
if (cached) ping(cached);
