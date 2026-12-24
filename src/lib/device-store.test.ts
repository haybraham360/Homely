import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { z } from 'zod';

import { readStored, removeStored, writeStored } from './device-store';

afterEach(() => jest.restoreAllMocks());

it('in a browser, keeps things only until the tab is closed', async () => {
  const tab = new Map<string, string>();
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => tab.get(k) ?? null,
      setItem: (k: string, v: string) => tab.set(k, v),
      removeItem: (k: string) => tab.delete(k),
    },
  });
  jest.replaceProperty(Platform, 'OS', 'web' as typeof Platform.OS);
  await writeStored('trips', ['an address']);
  expect(await AsyncStorage.getItem('trips')).toBeNull();
  expect(await readStored('trips', z.array(z.string()))).toEqual(['an address']);
  await removeStored('trips');
  expect(tab.size).toBe(0);
});
