/** @jest-environment node */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  checkMessage,
  findPackageName,
  runDoctor,
} = require('../../scripts/doctor');

const root = path.join(__dirname, '../..');
const cert = path.join(root, 'src/__fixtures__/certificate.pem');

// Both computed with the shell commands in Google's documentation:
// https://developers.google.com/identity/sms-retriever/verify
const PLAY_HASH = 'aP/jWJIIfHq';
const DEBUG_HASH = '+N1KiSGcrCh';

const hashes = [
  { label: 'Debug build', hash: DEBUG_HASH },
  { label: 'From Google Play', hash: PLAY_HASH },
];

let cwd;
beforeEach(() => {
  cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sms-doctor-'));
});
afterEach(() => {
  fs.rmSync(cwd, { recursive: true, force: true });
});

function write(file, content) {
  fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
  fs.writeFileSync(path.join(cwd, file), content);
}

function doctor(options, folder = cwd) {
  const lines = [];
  const result = runDoctor(options, {
    cwd: folder,
    home: cwd,
    log: (line) => lines.push(line),
  });
  return { ...result, output: lines.join('\n') };
}

describe('hashes', () => {
  it('computes the hash of an app signed by Google Play', () => {
    const { hashes: found, output } = doctor({
      package: 'com.example.app',
      cert,
    });
    expect(found).toEqual([{ label: 'From Google Play', hash: PLAY_HASH }]);
    expect(output).not.toContain('deployment_cert.der');
  });

  it('computes the hash of a debug build and points to the one from Play', () => {
    const { hashes: found, output } = doctor({}, path.join(root, 'example'));
    expect(found).toEqual([{ label: 'Debug build', hash: DEBUG_HASH }]);
    expect(output).toContain('--cert deployment_cert.der');
  });
});

describe('application ID', () => {
  it('comes from Gradle, with the suffixes of other builds', () => {
    write(
      'android/app/build.gradle.kts',
      'applicationId = "com.example.app"\napplicationIdSuffix = ".dev"\n'
    );
    expect(findPackageName(cwd)).toEqual({
      name: 'com.example.app',
      suffixes: ['.dev'],
    });
    expect(doctor({ cert }).output).toContain('--package com.example.app.dev');
  });

  it('comes from app.json in an Expo app', () => {
    write('app.json', '{"expo":{"android":{"package":"com.example.app"}}}');
    expect(findPackageName(cwd).name).toBe('com.example.app');
  });

  it('has to be given when there is none', () => {
    expect(() => doctor({ cert })).toThrow('--package');
  });
});

describe('message', () => {
  it('accepts a good one', () => {
    expect(checkMessage(`Your code is 123456\n${PLAY_HASH}`, hashes)).toEqual(
      []
    );
  });

  it.each([
    ['another hash', 'Your code is 123456 FA+9qCX9VSu', 'none of the hashes'],
    ['a decoded plus', 'Your code is 123456  N1KiSGcrCh', 'became a space'],
    ['a glued hash', `Your code is 123456.${PLAY_HASH}`, 'Put a space'],
    ['no code', `Hello ${PLAY_HASH}`, 'no code'],
    ['a long text', `${'a'.repeat(130)} 123456 ${PLAY_HASH}`, '149 bytes'],
  ])('finds %s', (_, message, problem) => {
    const problems = checkMessage(message, hashes);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(problem);
  });

  it('says which builds it does not work for', () => {
    const { ok, output } = doctor(
      { cert, message: `Your code is 123456 ${DEBUG_HASH}` },
      path.join(root, 'example')
    );
    expect(ok).toBe(true);
    expect(output).toContain('Works for: Debug build');
    expect(output).toContain('Not for: From Google Play');
  });
});
