#!/usr/bin/env node
const { runDoctor } = require('./doctor');

const HELP = `sms-retriever doctor [options]

Shows the hash your SMS must contain for each key that signs your app, and
checks a message against them. Run it in your app's folder.

  --cert <file>        The app signing key certificate from Google Play
                       (Play Console > App integrity > App signing)
  --keystore <file>    A keystore you sign with yourself, used with --alias.
  --alias <name>       keytool asks for its password.
  --message <text>     An SMS to check, exactly as your server sends it
  --package <name>     Application ID, if it is not the one in your project
`;

const OPTIONS = ['cert', 'keystore', 'alias', 'message', 'package'];

function parseOptions(args) {
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i].replace(/^--/, '');
    if (!args[i].startsWith('--') || !OPTIONS.includes(name)) {
      throw new Error(`Unknown option ${args[i]}\n\n${HELP}`);
    }
    if (args[i + 1] === undefined) {
      throw new Error(`--${name} needs a value`);
    }
    options[name] = args[i + 1];
  }
  return options;
}

function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command !== 'doctor' || args.includes('--help')) {
    console.log(HELP);
    process.exitCode =
      command && command !== 'doctor' && command !== '--help' ? 1 : 0;
    return;
  }
  const { ok } = runDoctor(parseOptions(args));
  process.exitCode = ok ? 0 : 1;
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
