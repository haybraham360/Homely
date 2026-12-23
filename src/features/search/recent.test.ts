import AsyncStorage from '@react-native-async-storage/async-storage';

import { addRecent, clearRecent, readRecent } from './recent';

beforeEach(() => AsyncStorage.clear());

describe('recent searches', () => {
  it('keeps the newest first, at most five, without repeats', async () => {
    for (const text of ['one', 'two', 'three', 'four', 'five', 'six', 'Two '])
      await addRecent(text);
    expect(await readRecent()).toEqual(['Two', 'six', 'five', 'four', 'three']);
  });

  it('can be cleared', async () => {
    await addRecent('studio in yaba');
    await clearRecent();
    expect(await readRecent()).toEqual([]);
  });

  it('ignores blank text and anything unreadable', async () => {
    await addRecent('   ');
    expect(await readRecent()).toEqual([]);
    await AsyncStorage.setItem('homely.recent-searches', '{not json');
    expect(await readRecent()).toEqual([]);
  });
});
