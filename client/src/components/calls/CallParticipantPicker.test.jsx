import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { fireEvent, getByRole, queryByText } from '@testing-library/dom';
import { expect, it, vi } from 'vitest';
import CallParticipantPicker from './CallParticipantPicker';

it('searches eligible people by name and invites the selected result', async () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  vi.useFakeTimers();
  const searchPeople = vi.fn().mockImplementation(async (_callId, query) => ({
    success: true, people: query === 'Ada' ? [{ id: 17, name: 'Ada Test', role: 'Recruitment Admin' }] : [],
  }));
  const addPerson = vi.fn().mockResolvedValue(true);
  try {
    await act(async () => root.render(<CallParticipantPicker callId="sample-call" searchPeople={searchPeople} addPerson={addPerson} t={(_key, fallback) => fallback} />));
    await act(async () => fireEvent.change(getByRole(host, 'searchbox'), { target: { value: 'Ada' } }));
    await act(async () => vi.advanceTimersByTimeAsync(400));
    expect(searchPeople).toHaveBeenCalledWith('sample-call', 'Ada');
    const invite = getByRole(host, 'button', { name: /Ada Test.*Invite/ });
    expect(queryByText(host, '#17')).toBeNull();
    await act(async () => fireEvent.click(invite));
    expect(addPerson).toHaveBeenCalledWith(17);
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    host.remove();
  }
});
