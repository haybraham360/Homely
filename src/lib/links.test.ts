import { readLinks, supportLink } from './links';

it('nothing set, nothing shown', () => {
  expect(readLinks({})).toEqual({ terms: null, privacy: null, whatsApp: null });
});

it('takes https pages and an international number', () => {
  expect(
    readLinks({
      EXPO_PUBLIC_TERMS_URL: 'https://example.com/terms',
      EXPO_PUBLIC_PRIVACY_URL: ' https://example.com/privacy ',
      EXPO_PUBLIC_SUPPORT_WHATSAPP: '+234 (801) 234-5678',
    }),
  ).toEqual({
    terms: 'https://example.com/terms',
    privacy: 'https://example.com/privacy',
    whatsApp: 'https://wa.me/2348012345678',
  });
});

it.each(['http://example.com', 'example.com/terms', 'javascript:alert(1)', ''])(
  'a page that is not https is left out: %s',
  (url) => expect(readLinks({ EXPO_PUBLIC_TERMS_URL: url }).terms).toBeNull(),
);

it.each(['08012345678', '+0801', 'call us', '+234'])('nor a number that would not work: %s', (n) =>
  expect(readLinks({ EXPO_PUBLIC_SUPPORT_WHATSAPP: n }).whatsApp).toBeNull(),
);

it('a chat about a booking starts with its code', () => {
  expect(supportLink('https://wa.me/234801', 'A1B2C3D4')).toBe(
    'https://wa.me/234801?text=Homely%20booking%20A1B2C3D4',
  );
});
