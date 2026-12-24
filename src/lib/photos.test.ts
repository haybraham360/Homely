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

it('a sample stay shows its stock photo, from its own folder', () => {
  const photo = toPhoto('samples/photos/living-01.jpg', 'A living room');
  expect(photo.uri).toBe(
    'https://x.supabase.co/storage/v1/object/public/stay-photos/samples/photos/living-01-1600.jpg',
  );
});

it('drawings, nothing, and anything unexpected show the placeholder', () => {
  for (const path of [
    'samples/x.svg',
    'samples/photos/../../stays/x/ab12.jpg',
    null,
    undefined,
    'stays/../secret.jpg',
    'https://e.com/a.jpg',
  ])
    expect(toPhoto(path, 'x')).toEqual({ uri: null });
});
