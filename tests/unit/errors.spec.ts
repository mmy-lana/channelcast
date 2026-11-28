import { describe, it, expect } from 'vitest';
import { describeAuthError, describeDataError, isNetworkFailure } from '../../src/lib/errors';

/**
 * Error-copy specification.
 *
 * The auth screen previously printed the SDK's raw `Failed to fetch`, which
 * tells a person nothing. Anything that reaches the UI has to name either the
 * cause or the next step, and validation text the SDK already phrases well
 * must survive untouched.
 */
describe('isNetworkFailure', () => {
  it('recognises the transport strings the SDK and the browser emit', () => {
    expect(isNetworkFailure('Failed to fetch')).toBe(true);
    expect(isNetworkFailure('TypeError: NetworkError when attempting to fetch resource.')).toBe(true);
    expect(isNetworkFailure('getaddrinfo ENOTFOUND fkqjvccuyfyaikyrlnnh.supabase.co')).toBe(true);
    expect(isNetworkFailure('Load failed')).toBe(true);
  });

  it('does not treat application errors as transport failures', () => {
    expect(isNetworkFailure('Invalid login credentials')).toBe(false);
    expect(isNetworkFailure('Password should be at least 6 characters.')).toBe(false);
    expect(isNetworkFailure(undefined)).toBe(false);
  });
});

describe('describeAuthError', () => {
  it('replaces a raw transport error with an actionable sentence', () => {
    const copy = describeAuthError('Failed to fetch');
    expect(copy).toContain('Could not reach the authentication service');
    expect(copy).not.toContain('fetch');
  });

  it('explains rate limiting and duplicate accounts', () => {
    expect(describeAuthError('Request rate limit reached', 429)).toContain('Too many attempts');
    expect(describeAuthError('User already registered')).toContain('Use Sign in instead');
  });

  it('passes through validation copy the SDK already writes for people', () => {
    expect(describeAuthError('Password should be at least 6 characters.')).toBe(
      'Password should be at least 6 characters.',
    );
  });

  it('never renders an empty message', () => {
    expect(describeAuthError(undefined)).toContain('try again');
    expect(describeAuthError('')).toContain('try again');
  });
});

describe('describeDataError', () => {
  it('turns a dropped connection into a retry hint', () => {
    expect(describeDataError('Failed to fetch')).toContain('Could not reach the server');
  });

  it('keeps a real database message intact', () => {
    expect(describeDataError('permission denied for table messages')).toBe(
      'permission denied for table messages',
    );
  });
});
