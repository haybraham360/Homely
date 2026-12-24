import { toPhoto } from './photos';

jest.mock('./env', () => ({
  getEnv: () => ({ EXPO_PUBLIC_SUPABASE_URL: 'https://x.supabase.co' }),
}));

it('a real photo comes in two widths, with its words', () => {
  const photo = toPhoto('stays/ikoyi-001/ab12.jpg', 'The living room');
  expect(photo.alt).toBe('The living room');
  expect(photo.sizes?.map((s) => s.uri)).toEqual([
    'https://x.supabase.co/storage/v1/object/public/stay-photos/stays/ikoyi-001/ab12-640.jpg',
    'https://x.supabase.co/storage/v1/object/public/stay-photos/stays/ikoyi-001/ab12-1600.jpg',
  ]);
});

it('samples, nothing, and anything unexpected show the placeholder', () => {
  for (const path of [
    'samples/x.svg',
    null,
    undefined,
    'stays/../secret.jpg',
    'https://e.com/a.jpg',
  ])
    expect(toPhoto(path, 'x')).toEqual({ uri: null });
});
