import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyUploadedFile,
  evaluateAntiSpam,
  isValidEmail,
  isValidPhone,
  sanitizeSafeUrl,
  validatePasswordStrength,
  validateUsername,
} from './validators';
import { buildOtpAuthUri, generateTotpCode, generateTotpSecret, verifyTotpCode } from './totp';

test('password strength enforces length, case, and digit', () => {
  assert.equal(validatePasswordStrength('short').valid, false);
  assert.equal(validatePasswordStrength('lowercase1').valid, false);
  assert.equal(validatePasswordStrength('NoDigitsHere').valid, false);
  assert.equal(validatePasswordStrength('Segura2026').valid, true);
});

test('username validation normalizes and rejects invalid characters', () => {
  assert.equal(validateUsername('ab').valid, false);
  assert.equal(validateUsername('user name!').valid, false);
  assert.equal(validateUsername('carlos_dev.01').valid, true);
});

test('email and phone validators accept valid inputs and reject malformed ones', () => {
  assert.equal(isValidEmail('usuario@nexo.app'), true);
  assert.equal(isValidEmail('invalido@'), false);
  assert.equal(isValidPhone('+525512345678'), true);
  assert.equal(isValidPhone('123'), false);
});

test('URL sanitizer blocks javascript: and data: schemes', () => {
  assert.equal(sanitizeSafeUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeSafeUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(sanitizeSafeUrl('https://nexo.app/perfil'), 'https://nexo.app/perfil');
  assert.equal(sanitizeSafeUrl('/uploads/foto.png'), '/uploads/foto.png');
});

test('file upload classifier blocks dangerous executables and active SVGs', () => {
  const exe = classifyUploadedFile('malware.exe', 'application/octet-stream', 1024, 10_000_000);
  assert.equal(exe.allowed, false);
  const ps1 = classifyUploadedFile('script.ps1', 'text/plain', 500, 10_000_000);
  assert.equal(ps1.allowed, false);
  const svg = classifyUploadedFile('avatar.svg', 'image/svg+xml', 500, 10_000_000);
  assert.equal(svg.allowed, false);
  const pdf = classifyUploadedFile('manual.pdf', 'application/pdf', 2048, 10_000_000);
  assert.equal(pdf.allowed, true);
  assert.equal(pdf.category, 'document');
  const zip = classifyUploadedFile('proyecto.zip', 'application/zip', 4096, 10_000_000);
  assert.equal(zip.allowed, true);
  assert.equal(zip.category, 'archive');
});

test('anti-spam blocks flood rate and repeated duplicate messages', () => {
  const now = 1_000_000;
  const flood = evaluateAntiSpam([now - 500, now - 400, now - 300, now - 200], ['a', 'b', 'c', 'd'], 'e', now, 4);
  assert.equal(flood.allowed, false);

  const dup = evaluateAntiSpam([now - 5000], ['hola', 'hola', 'hola'], 'hola', now, 10);
  assert.equal(dup.allowed, false);

  const ok = evaluateAntiSpam([now - 5000], ['hola'], 'buenos días', now, 6);
  assert.equal(ok.allowed, true);
});

test('TOTP RFC 6238 generates and verifies 6-digit codes deterministically', () => {
  const secret = generateTotpSecret();
  assert.ok(secret.length >= 16);
  const ts = 1_700_000_000_000;
  const code = generateTotpCode(secret, ts);
  assert.match(code, /^\d{6}$/);
  assert.equal(verifyTotpCode(secret, code, ts), true);
  assert.equal(verifyTotpCode(secret, '000000', ts + 600_000), false);
  const uri = buildOtpAuthUri('carlos@nexo.app', secret, 'Nexo');
  assert.ok(uri.startsWith('otpauth://totp/'));
});
