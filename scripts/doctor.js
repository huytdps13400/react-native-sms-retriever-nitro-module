/**
 * Explains why a one-time code is not filled in.
 *
 * Google Play services only hands an SMS to the app whose hash it contains.
 * That hash depends on the certificate the installed app is signed with, so
 * a debug build, a release build and the same app from Google Play usually
 * have three different ones.
 */
const { Buffer } = require('node:buffer');
const { execFileSync } = require('node:child_process');
const { createHash, X509Certificate } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HASH_LENGTH = 11;
const MAX_MESSAGE_BYTES = 140;

/** The same steps as AppSignatureHelper.kt, which runs on the device. */
function appHash(packageName, certificate) {
  const signature = certificate.raw.toString('hex');
  return createHash('sha256')
    .update(`${packageName} ${signature}`)
    .digest()
    .subarray(0, 9)
    .toString('base64')
    .slice(0, HASH_LENGTH);
}

/** Application ID from a bare project's Gradle file or an Expo config. */
function findPackageName(cwd) {
  for (const file of ['build.gradle', 'build.gradle.kts']) {
    const gradle = readIfExists(path.join(cwd, 'android/app', file));
    const id = gradle?.match(/\bapplicationId\s*=?\s*["']([\w.]+)["']/);
    if (id) {
      const suffixes = [
        ...gradle.matchAll(/\bapplicationIdSuffix\s*=?\s*["']([\w.]+)["']/g),
      ].map((match) => match[1]);
      return { name: id[1], suffixes };
    }
  }

  const appJson = readIfExists(path.join(cwd, 'app.json'));
  const name = appJson && JSON.parse(appJson).expo?.android?.package;
  return name ? { name, suffixes: [] } : null;
}

function readIfExists(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

/** Read a certificate from a keystore. Without a password, keytool asks for it. */
function certificateFromKeystore(keystore, alias, password) {
  const args = ['-exportcert', '-rfc', '-keystore', keystore, '-alias', alias];
  if (password) {
    args.push('-storepass', password);
  }
  let output;
  try {
    output = execFileSync('keytool', args, {
      encoding: 'utf8',
      stdio: [
        password ? 'ignore' : 'inherit',
        'pipe',
        password ? 'pipe' : 'inherit',
      ],
    });
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new Error(
        'keytool was not found. It comes with the JDK that builds Android apps.'
      );
    }
    throw new Error(
      `keytool could not read "${alias}" from ${keystore}. ${(error.stdout || '').trim()}`.trim()
    );
  }
  // keytool may print other lines around the certificate
  const pem = output.match(
    /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/
  );
  if (!pem) {
    throw new Error(
      `keytool returned no certificate for "${alias}" in ${keystore}.`
    );
  }
  return new X509Certificate(pem[0]);
}

/**
 * What is wrong with an SMS. `hashes` are the ones of this app.
 *
 * @returns {string[]} empty when the message is fine
 */
function checkMessage(message, hashes) {
  const problems = [];

  const bytes = Buffer.byteLength(message, 'utf8');
  if (bytes > MAX_MESSAGE_BYTES) {
    problems.push(
      `It is ${bytes} bytes long. Google allows ${MAX_MESSAGE_BYTES}.`
    );
  }

  const words = message.split(/\s+/);
  if (!hashes.some(({ hash }) => words.includes(hash))) {
    const glued = hashes.find(({ hash }) => message.includes(hash));
    const decoded = hashes.find(
      ({ hash }) =>
        hash.includes('+') && message.includes(hash.replaceAll('+', ' '))
    );
    if (glued) {
      problems.push(`Put a space or a new line around the hash ${glued.hash}.`);
    } else if (decoded) {
      problems.push(
        `The "+" in the hash ${decoded.hash} became a space. URL-encode the message when you call your SMS provider.`
      );
    } else {
      problems.push('It contains none of the hashes above.');
    }
  }

  const withoutHashes = words.filter(
    (word) => !hashes.some(({ hash }) => hash === word)
  );
  if (!/(?<!\d)\d{4,8}(?!\d)/.test(withoutHashes.join(' '))) {
    problems.push(
      'It has no code of 4 to 8 digits, which is what this library looks for.'
    );
  }
  return problems;
}

function runDoctor(
  { package: packageOption, cert, keystore, alias, message },
  { cwd = process.cwd(), home = os.homedir(), log = console.log } = {}
) {
  const found = packageOption
    ? { name: packageOption, suffixes: [] }
    : findPackageName(cwd);
  if (!found) {
    throw new Error(
      'No application ID found here. Run this in your app, or add --package com.your.app'
    );
  }
  if (keystore && !alias) {
    throw new Error('--keystore needs --alias, the name of the key in it.');
  }

  const hashes = [];
  const add = (label, certificate) =>
    hashes.push({ label, hash: appHash(found.name, certificate) });

  const debugKeystore = [
    path.join(cwd, 'android/app/debug.keystore'),
    path.join(home, '.android/debug.keystore'),
  ].find((file) => fs.existsSync(file));
  if (debugKeystore) {
    // Android's debug keystore always has this alias and password
    add(
      'Debug build',
      certificateFromKeystore(debugKeystore, 'androiddebugkey', 'android')
    );
  }
  if (keystore) {
    const file = path.resolve(cwd, keystore);
    if (!fs.existsSync(file)) {
      throw new Error(`${file} does not exist.`);
    }
    add('Signed with your key', certificateFromKeystore(file, alias));
  }
  if (cert) {
    let certificate;
    try {
      certificate = new X509Certificate(
        fs.readFileSync(path.resolve(cwd, cert))
      );
    } catch (error) {
      throw new Error(
        `${cert} could not be read as a certificate: ${error.message}`
      );
    }
    add('From Google Play', certificate);
  }

  log(`App: ${found.name}\n`);
  if (hashes.length === 0) {
    log('No key to compute a hash from. Add --cert or --keystore.');
    return { ok: false, hashes, problems: [] };
  }

  const width = Math.max(...hashes.map(({ label }) => label.length));
  hashes.forEach(({ label, hash }) => log(`  ${label.padEnd(width)}  ${hash}`));

  if (found.suffixes.length > 0) {
    log(
      `\nYour Gradle file adds ${found.suffixes.join(', ')} to the application ID of some builds, which changes their hash. For those, add --package ${found.name}${found.suffixes[0]}`
    );
  }
  if (!cert) {
    log(
      '\nGoogle Play signs your app with its own key, so installs from Play need another hash.\nDownload the app signing key certificate in Play Console > App integrity > App signing,\nthen add --cert deployment_cert.der'
    );
  }

  let problems = [];
  if (message !== undefined) {
    problems = checkMessage(message, hashes);
    log('\nMessage:');
    if (problems.length === 0) {
      const words = message.split(/\s+/);
      const matches = hashes.filter(({ hash }) => words.includes(hash));
      log(`  ✔ Works for: ${matches.map(({ label }) => label).join(', ')}`);
      const others = hashes.filter((entry) => !matches.includes(entry));
      if (others.length > 0) {
        log(
          `  Not for: ${others.map(({ label }) => label).join(', ')}, which needs its own hash`
        );
      }
    }
    problems.forEach((problem) => log(`  ✖ ${problem}`));
  }

  return { ok: problems.length === 0, hashes, problems };
}

module.exports = { appHash, checkMessage, findPackageName, runDoctor };
