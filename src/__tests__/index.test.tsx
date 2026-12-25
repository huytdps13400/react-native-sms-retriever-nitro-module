type Listener = (value: string) => void;
const mockListeners: Record<string, Listener> = {};
let mockResolve: Listener;
let mockReject: (error: Error) => void;

// The smallest React that runs the hook without a renderer, at the moment when loading is over.
jest.mock('react', () => ({
  useState: (initial: unknown) => [
    initial === true ? false : initial,
    () => {},
  ],
  useRef: (initial: unknown) => ({ current: initial }),
  useCallback: (fn: unknown) => fn,
  useEffect: (effect: () => void) => effect(),
}));
jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('../SMSRetrieverNitro', () => ({
  __esModule: true,
  default: class {
    getAppHash = async () => 'FA+9qCX9VSu';
    getStatus = async () => ({});
    startListeningWithPromise = () =>
      new Promise((resolve, reject) => {
        mockResolve = resolve;
        mockReject = reject;
      });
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

const { useSMSRetriever } = require('../index');

describe('useSMSRetriever', () => {
  const printed: unknown[][] = [];
  beforeEach(() => {
    printed.length = 0;
    (['log', 'info', 'warn', 'error', 'debug'] as const).forEach((level) =>
      jest.spyOn(console, level).mockImplementation((...args) => {
        printed.push(args);
      })
    );
  });
  afterEach(() => jest.restoreAllMocks());

  it('delivers a code once and never prints it', async () => {
    const onSuccess = jest.fn();
    const onSMSReceived = jest.fn();
    const hook = useSMSRetriever({
      autoStart: false,
      onSuccess,
      onSMSReceived,
    });
    const result = hook.startListening();

    // The order in which the native side reports a message.
    mockListeners.message!('Your code is 482913 FA+9qCX9VSu');
    mockListeners.code!('482913');
    mockResolve('482913');

    await expect(result).resolves.toBe('482913');
    expect(onSuccess.mock.calls).toEqual([['482913']]);
    expect(onSMSReceived.mock.calls).toEqual([
      ['Your code is 482913 FA+9qCX9VSu'],
    ]);
    expect(JSON.stringify(printed)).not.toContain('482913');
  });

  it('still delivers a code that arrives after the timeout', async () => {
    const onSuccess = jest.fn();
    const hook = useSMSRetriever({ autoStart: false, onSuccess });
    const result = hook.startListening();
    mockReject(new Error('SMS retrieval UI timeout'));
    await expect(result).rejects.toThrow('timeout');

    mockListeners.code!('482913');
    expect(onSuccess.mock.calls).toEqual([['482913']]);
  });

  it('delivers a code once when a second start was refused', async () => {
    const onSuccess = jest.fn();
    const hook = useSMSRetriever({ autoStart: false, onSuccess });
    const first = hook.startListening();
    const resolveFirst = mockResolve;
    const second = hook.startListening();
    mockReject(new Error('SMS listener is already active'));
    await expect(second).rejects.toThrow('already active');

    mockListeners.code!('482913');
    resolveFirst('482913');
    await first;
    expect(onSuccess.mock.calls).toEqual([['482913']]);
  });

  it('starts by itself once when autoStart is on', () => {
    mockResolve = undefined as unknown as Listener;
    useSMSRetriever();
    expect(mockResolve).toBeDefined();
  });
});
