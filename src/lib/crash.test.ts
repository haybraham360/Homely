import { cleanStack, describeCrash, showingScreen } from './crash';

jest.mock('./supabase', () => ({ supabase: {} }));

it('keeps where in our code, on both kinds of phone', () => {
  expect(
    cleanStack(
      'TypeError: x\n    at openStay (address at index.android.bundle:1:2345)\n    at http://10.0.0.2:8081/index.bundle?platform=ios:9:1',
    ),
  ).toBe('openStay index.android.bundle:1:2345\n? index.bundle:9:1');
  expect(
    cleanStack('openStay@/var/containers/ABC-123/main.jsbundle:1:2345\n@main.jsbundle:1:9'),
  ).toBe('openStay main.jsbundle:1:2345\n? main.jsbundle:1:9');
});

it('never sends the message, an id or anything typed', () => {
  showingScreen(['stay', '[id]']);
  const error = new TypeError('Ada at 12 Secret Close, 08031234567');
  error.stack = `${error}\nada@example.com said hello\n    at f (address at index.android.bundle:1:2)`;
  const report = describeCrash(error);
  expect(report).toMatchObject({
    p_kind: 'TypeError',
    p_screen: '/stay/[id]',
    p_stack: 'f index.android.bundle:1:2',
  });
  expect(JSON.stringify(report)).not.toMatch(/Ada|Secret|0803|example/i);
  showingScreen(['stay', '8d1f7c']);
  expect(describeCrash('just text')).toMatchObject({
    p_kind: 'Unknown',
    p_screen: '/',
    p_stack: '',
  });
});

it('drops a message that looks like a line of our code', () => {
  const error = new Error('at Ada 08031234567 (a:1:2)');
  error.stack = `Error: ${error.message}\n    at f (address at index.android.bundle:1:2)`;
  expect(describeCrash(error).p_stack).toBe('f index.android.bundle:1:2');
});
