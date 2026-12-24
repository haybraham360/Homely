import { supabase } from '@/lib/supabase';

import { saveStay, SavedError, unsaveStay } from './api';

jest.mock('@/lib/supabase', () => {
  const chain = { insert: jest.fn(), delete: jest.fn(), eq: jest.fn() };
  return {
    supabase: {
      auth: { getSession: jest.fn() },
      from: jest.fn(() => chain),
      chain,
    },
  };
});

const mock = supabase as unknown as {
  auth: { getSession: jest.Mock };
  from: jest.Mock;
  chain: { insert: jest.Mock; delete: jest.Mock; eq: jest.Mock };
};

function signedInAs(id: string | null) {
  mock.auth.getSession.mockResolvedValue({ data: { session: id ? { user: { id } } : null } });
}

beforeEach(() => {
  jest.clearAllMocks();
  signedInAs('user-1');
  mock.chain.delete.mockReturnValue(mock.chain);
});

describe('saveStay', () => {
  it('saves for whoever is signed in now, not whoever was signed in when the heart was tapped', async () => {
    mock.chain.insert.mockResolvedValue({ error: null });
    await saveStay('stay-1');
    expect(mock.from).toHaveBeenCalledWith('saved_listings');
    expect(mock.chain.insert).toHaveBeenCalledWith({ user_id: 'user-1', listing_id: 'stay-1' });
  });

  it('a stay already saved is not an error', async () => {
    mock.chain.insert.mockResolvedValue({ error: { code: '23505' } });
    await expect(saveStay('stay-1')).resolves.toBeUndefined();
  });

  it('a stay the guest may not save is a named error', async () => {
    mock.chain.insert.mockResolvedValue({ error: { code: '42501' } });
    await expect(saveStay('stay-1')).rejects.toEqual(new SavedError('not_available'));
  });

  it('signed out is a named error, and nothing is sent', async () => {
    signedInAs(null);
    await expect(saveStay('stay-1')).rejects.toEqual(new SavedError('not_signed_in'));
    expect(mock.chain.insert).not.toHaveBeenCalled();
  });

  it('a failed connection is offline', async () => {
    mock.chain.insert.mockResolvedValue({
      error: { message: 'FetchError: fetch failed: Unable to resolve host' },
    });
    await expect(saveStay('stay-1')).rejects.toEqual(new SavedError('offline'));
  });
});

describe('unsaveStay', () => {
  it('removes only this person’s save of this stay', async () => {
    mock.chain.eq.mockReturnValueOnce(mock.chain).mockResolvedValueOnce({ error: null });
    await unsaveStay('stay-1');
    expect(mock.chain.eq).toHaveBeenNthCalledWith(1, 'user_id', 'user-1');
    expect(mock.chain.eq).toHaveBeenNthCalledWith(2, 'listing_id', 'stay-1');
  });
});
