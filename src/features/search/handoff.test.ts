import { handOff, takeHandoff } from './handoff';

describe('handoff', () => {
  it('passes typed text from Search to Results once', () => {
    const id = handOff('2 bedroom lekki');
    expect(takeHandoff(id)).toBe('2 bedroom lekki');
    expect(takeHandoff(id)).toBeNull();
  });

  it('knows nothing about an id it did not make, such as one from a link', () => {
    expect(takeHandoff('made-up')).toBeNull();
    expect(takeHandoff(undefined)).toBeNull();
  });
});
