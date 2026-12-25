import { readFileSync } from 'fs';
import { join } from 'path';

const root = join(__dirname, '../..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

describe('the SMS and its code stay private', () => {
  it.each([
    'android/src/main/java/com/margelo/nitro/com/smsretriever/HybridSMSRetriever.kt',
    'android/src/main/java/com/smsretriever/SmsRetrieverModule.kt',
  ])('does not put them in a log line of %s', (path) => {
    const leaks = read(path)
      .split('\n')
      .filter((line) => /\bLog\.\w+\(/.test(line))
      .filter((line) => /\$\{?(sms|otp)\b|SMS received: \$/.test(line));
    expect(leaks).toEqual([]);
  });
});

describe('Expo config plugin', () => {
  it('leaves the app config alone', () => {
    const config = { name: 'app', android: { permissions: ['CAMERA'] } };
    expect(require('../../app.plugin.js')(config)).toEqual({
      name: 'app',
      android: { permissions: ['CAMERA'] },
    });
  });

  it('asks for no SMS permission', () => {
    expect(read('app.plugin.js')).not.toMatch(/(READ|RECEIVE)_SMS/);
    expect(read('android/src/main/AndroidManifest.xml')).not.toMatch(/_SMS/);
  });
});
