import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NATIVE_BUILD_TARGETS,
  detectClientPlatform,
  isRunningStandalone,
} from './platform';

test('detectClientPlatform identifies iOS, Android, Windows, macOS, and Linux accurately', () => {
  assert.equal(
    detectClientPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15'),
    'ios'
  );
  assert.equal(
    detectClientPlatform('Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36'),
    'android'
  );
  assert.equal(
    detectClientPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'),
    'windows'
  );
  assert.equal(
    detectClientPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36'),
    'mac'
  );
  assert.equal(
    detectClientPlatform('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36'),
    'linux'
  );
});

test('isRunningStandalone detects installed PWA/desktop/native shell modes', () => {
  assert.equal(isRunningStandalone(true, false), true);
  assert.equal(isRunningStandalone(false, true), true);
  assert.equal(isRunningStandalone(false, false), false);
});

test('NATIVE_BUILD_TARGETS covers Android .APK only', () => {
  assert.deepEqual(
    NATIVE_BUILD_TARGETS.map((t) => t.id),
    ['apk']
  );
  for (const target of NATIVE_BUILD_TARGETS) {
    assert.ok(target.commands.length >= 3);
    assert.ok(target.outputHint.length > 0);
  }
});
