import { describe, expect, it } from 'vitest';
import {
  SUCCESS_AUTO_DISMISS_MS,
  classifyInformationMessage,
  createInformationQueue,
} from './informationMessages';

describe('information message classification', () => {
  it('makes the login security check important', () => {
    expect(
      classifyInformationMessage({ type: 'error', message: 'Please complete the security check.' })
    ).toBe('important');
  });

  it('makes money, gate, permission and account messages important', () => {
    for (const message of [
      'Payment failed. Your card was declined.',
      'Withdrawal rejected by the bank.',
      'Two-factor authentication required.',
      'Please complete your NIN verification to continue.',
      'Permission denied for this dashboard.',
      'Your account is suspended. Contact support.',
    ]) {
      expect(classifyInformationMessage({ type: 'error', message })).toBe('important');
    }
  });

  it('keeps routine load and validation errors ordinary', () => {
    for (const message of [
      'Failed to load payments.',
      'Please enter a valid email address.',
      'Title is required.',
      'No internet connection.',
    ]) {
      expect(classifyInformationMessage({ type: 'error', message })).toBe('ordinary');
    }
  });

  it('treats success as success and honours explicit importance', () => {
    expect(classifyInformationMessage({ type: 'success', message: 'Saved.' })).toBe('success');
    expect(
      classifyInformationMessage({ type: 'error', message: 'Payment failed.', importance: 'ordinary' })
    ).toBe('ordinary');
  });
});

describe('information message queue', () => {
  it('shows one important modal at a time, queues and dedupes', () => {
    const queue = createInformationQueue();
    queue.push({ type: 'error', message: 'Payment failed.' });
    queue.push({ type: 'error', message: 'Payment failed.' });
    queue.push({ type: 'error', message: 'Account is suspended.' });
    expect(queue.getState().important.message).toBe('Payment failed.');
    expect(queue.getState().importantQueueLength).toBe(1);
    queue.closeImportant();
    expect(queue.getState().important.message).toBe('Account is suspended.');
    queue.closeImportant();
    expect(queue.getState().important).toBeNull();
  });

  it('success auto-dismisses by contract and never covers important', () => {
    expect(SUCCESS_AUTO_DISMISS_MS).toBe(2500);
    const queue = createInformationQueue();
    const item = queue.push({ type: 'success', message: 'Profile updated.' });
    queue.clearSuccess(item.id);
    expect(queue.getState().success).toBeNull();
    queue.push({ type: 'error', message: 'Payment failed.' });
    expect(queue.push({ type: 'success', message: 'Saved.' })).toBeNull();
  });

  it('ordinary cards persist until closed and are capped', () => {
    const queue = createInformationQueue();
    queue.push({ type: 'error', message: 'Failed to load A.' });
    queue.push({ type: 'error', message: 'Failed to load B.' });
    queue.push({ type: 'info', message: 'Update available.' });
    queue.push({ type: 'error', message: 'Failed to load C.' });
    expect(queue.getState().ordinary).toHaveLength(3);
    queue.closeOrdinary(queue.getState().ordinary[0].id);
    expect(queue.getState().ordinary).toHaveLength(2);
  });
});
