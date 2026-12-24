import { onlineManager } from '@tanstack/react-query';

import {
  checkCode,
  checkEmail,
  checkFirstName,
  RESEND_SECONDS,
  resendWait,
  signInErrorCode,
  signInWords,
  signOutWords,
  type SignInErrorCode,
  testInbox,
} from './sign-in';

describe('checkEmail', () => {
  it('accepts an email, trimmed and lower-cased', () => {
    expect(checkEmail('  Ada@Example.COM ')).toEqual({ ok: true, value: 'ada@example.com' });
  });
  it.each(['', '   ', 'ada', 'ada@', '@example.com', 'ada example@x.com'])('refuses %p', (text) => {
    expect(checkEmail(text)).toEqual({
      ok: false,
      error: 'Enter your email address, like ada@example.com.',
    });
  });
});

describe('checkCode', () => {
  it('accepts six digits, even with spaces', () => {
    expect(checkCode('123 456')).toEqual({ ok: true, value: '123456' });
    expect(checkCode(' 012345 ')).toEqual({ ok: true, value: '012345' });
  });
  it.each(['', '12345', '1234567', 'abcdef', '12-456'])('refuses %p', (text) => {
    expect(checkCode(text)).toEqual({ ok: false, error: 'Enter the 6-digit code from the email.' });
  });
});

describe('checkFirstName', () => {
  it('trims the name', () => {
    expect(checkFirstName('  Ọlá ')).toEqual({ ok: true, value: 'Ọlá' });
  });
  it('needs a name', () => {
    expect(checkFirstName('   ')).toEqual({ ok: false, error: 'Enter your first name.' });
  });
  it('keeps to 60 characters', () => {
    expect(checkFirstName('a'.repeat(61))).toEqual({
      ok: false,
      error: 'Use 60 characters or fewer.',
    });
  });
});

describe('signInErrorCode', () => {
  it('reads Supabase error codes', () => {
    expect(signInErrorCode({ code: 'otp_expired' })).toBe('code_wrong');
    expect(signInErrorCode({ code: 'over_email_send_rate_limit' })).toBe('too_many');
    expect(signInErrorCode({ code: 'over_request_rate_limit' })).toBe('too_many');
    expect(signInErrorCode({ code: 'email_address_invalid' })).toBe('email_invalid');
  });
  it('treats a failed connection as offline', () => {
    expect(signInErrorCode({ message: 'fetch failed: Unable to resolve host' })).toBe('offline');
    expect(signInErrorCode(new TypeError('Network request failed'))).toBe('offline');
  });
  it('a slow server is not called offline, and no connection always is', () => {
    const slow = { name: 'AuthRetryableFetchError', message: 'aborted' };
    expect(signInErrorCode(slow)).toBe('unavailable');
    onlineManager.setOnline(false);
    expect(signInErrorCode(slow)).toBe('offline');
    onlineManager.setOnline(true);
  });
  it('anything else is unavailable', () => {
    expect(signInErrorCode({ code: 'something_new' })).toBe('unavailable');
    expect(signInErrorCode(undefined)).toBe('unavailable');
  });
});

describe('signInWords', () => {
  const codes: SignInErrorCode[] = [
    'code_wrong',
    'too_many',
    'email_invalid',
    'offline',
    'unavailable',
  ];
  it.each(codes)('%s says what to do next, without "Oops", "Sorry" or "!"', (code) => {
    const words = signInWords(code);
    expect(words.length).toBeGreaterThan(10);
    expect(words).not.toMatch(/oops|sorry|!/i);
  });
  it('uses the offline wording from docs/06', () => {
    expect(signInWords('offline')).toBe("You're offline. Connect to the internet, then try again.");
  });
});

describe('resendWait', () => {
  it('counts down whole seconds from the send', () => {
    expect(RESEND_SECONDS).toBe(60);
    expect(resendWait(1_000, 1_000)).toBe(60);
    expect(resendWait(1_000, 1_500)).toBe(60);
    expect(resendWait(1_000, 31_000)).toBe(30);
    expect(resendWait(1_000, 61_000)).toBe(0);
    expect(resendWait(1_000, 99_000)).toBe(0);
  });
  it('is zero before anything was sent', () => {
    expect(resendWait(null, 5_000)).toBe(0);
  });
});

describe('signOutWords', () => {
  it('says offline when offline, and never "signing in"', () => {
    expect(signOutWords({ message: 'fetch failed: no route' })).toBe(signInWords('offline'));
    expect(signOutWords({ code: 'x' })).toBe(
      "Signing out isn't working right now. Try again in a minute.",
    );
  });
});

describe('too many codes', () => {
  it('does not promise that a minute is enough', () => {
    expect(signInWords('too_many')).not.toMatch(/minute/);
  });
});

it('the test inbox is only for the demo on a home network, never a release or a real server', () => {
  expect(testInbox('http://192.168.0.5:54321', true)).toBe('http://192.168.0.5:54324');
  expect(testInbox('http://192.168.0.5:54321', false)).toBeNull();
  expect(testInbox('https://abc.supabase.co', true)).toBeNull();
});
