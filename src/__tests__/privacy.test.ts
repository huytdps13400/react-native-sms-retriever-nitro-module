import { readFileSync } from 'fs';
import { join } from 'path';

type Listener = (value: string) => void;
const mockListeners: Record<string, Listener> = {};

// The smallest React that lets the hook register its listeners without a renderer.
jest.mock('react', () => ({
  useState: (initial: unknown) => [initial, () => {}],
  useRef: () => ({ current: true }),
  useCallback: (fn: unknown) => fn,
  useEffect: (effect: () => void) => effect(),
}));
jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('../SMSRetrieverNitro', () => ({
  __esModule: true,
  default: class {
    startListeningWithPromise = () => new Promise(() => {});
    onSMSRetrieved = (fn: Listener) => {
      mockListeners.code = fn;
      return () => {};
    };
    onSMSReceived = (fn: Listener) => {
      mockListeners.message = fn;
      return () => {};
    };
    onSMSError = () => () => {};
  },
}));

const root = join(__dirname, '../..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

describe('the SMS and its code stay private', () => {
  it('does not print them from the hook', () => {
    const printed: unknown[][] = [];
    (['log', 'info', 'warn', 'error', 'debug'] as const).forEach((level) =>
      jest.spyOn(console, level).mockImplementation((...args) => {
        printed.push(args);
      })
    );
    const onSuccess = jest.fn();
    const onSMSReceived = jest.fn();

    const { useSMSRetriever } = require('../index');
    useSMSRetriever({ onSuccess, onSMSReceived });
    mockListeners.message!('Your code is 482913 FA+9qCX9VSu');
    mockListeners.code!('482913');

    expect(onSMSReceived).toHaveBeenCalledWith(
      'Your code is 482913 FA+9qCX9VSu'
    );
    expect(onSuccess).toHaveBeenCalledWith('482913');
    expect(JSON.stringify(printed)).not.toContain('482913');
    jest.restoreAllMocks();
  });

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
