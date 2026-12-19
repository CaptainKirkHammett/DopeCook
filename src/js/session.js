// Who is logged in: 'editor' (family password) or 'viewer' (read-only password).
// This only shapes the screen; the server enforces the rules on every change.
import { getPref, setPref } from './cache.js';

let role = getPref('role') === 'viewer' ? 'viewer' : 'editor';
const listeners = new Set();

export const canEdit = () => role === 'editor';
export const currentRole = () => role;

export function setRole(next) {
  const value = next === 'viewer' ? 'viewer' : 'editor';
  setPref('role', value);
  if (value !== role) {
    role = value;
    listeners.forEach((fn) => fn(role));
  }
}

export function onRoleChange(fn) {
  listeners.add(fn);
}

// Whether the server has an AI provider configured (from /api/session).
let aiEnabled = getPref('aiEnabled') === true;
export const isAiEnabled = () => aiEnabled;
export function setAiEnabled(value) {
  aiEnabled = Boolean(value);
  setPref('aiEnabled', aiEnabled);
}
