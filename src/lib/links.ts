// How to reach us, and our terms and privacy pages. Each is hidden until it is set, so nobody
// taps a link that leads nowhere. EXPO_PUBLIC_ values are built into the app: nothing secret here.
import { parseUrl } from './urls.ts';

export type Links = { terms: string | null; privacy: string | null; whatsApp: string | null };

function page(value: string | undefined): string | null {
  const url = value?.trim();
  return url && parseUrl(url)?.protocol === 'https:' ? url : null;
}

/** An international number, such as +234 801 234 5678, as a link that opens a chat with us. */
function chat(value: string | undefined): string | null {
  const number = /^\+([1-9]\d{7,14})$/.exec((value ?? '').replace(/[\s()-]/g, ''))?.[1];
  return number ? `https://wa.me/${number}` : null;
}

export function readLinks(source: Record<string, string | undefined>): Links {
  return {
    terms: page(source.EXPO_PUBLIC_TERMS_URL),
    privacy: page(source.EXPO_PUBLIC_PRIVACY_URL),
    whatsApp: chat(source.EXPO_PUBLIC_SUPPORT_WHATSAPP),
  };
}

/** Expo only fills in `process.env.EXPO_PUBLIC_*` written out in full. */
export function getLinks(): Links {
  return readLinks({
    EXPO_PUBLIC_TERMS_URL: process.env.EXPO_PUBLIC_TERMS_URL,
    EXPO_PUBLIC_PRIVACY_URL: process.env.EXPO_PUBLIC_PRIVACY_URL,
    EXPO_PUBLIC_SUPPORT_WHATSAPP: process.env.EXPO_PUBLIC_SUPPORT_WHATSAPP,
  });
}

/** The booking code saves the guest typing it. It says nothing about them or the stay. */
export function supportLink(whatsApp: string, bookingCode?: string): string {
  return bookingCode
    ? `${whatsApp}?text=${encodeURIComponent(`Homely booking ${bookingCode}`)}`
    : whatsApp;
}
