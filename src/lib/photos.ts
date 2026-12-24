// Where a stay's photos are. The import (scripts/import-stays.mts) saves each in two widths.
// Sample stays have no real photos and show the plain placeholder (docs/04).
import type { Photo } from '@/ui/photo-swiper';

import { getEnv } from './env';

const REAL = /^stays\/[a-z0-9-]+\/[0-9a-f]+\.jpg$/;

export function toPhoto(path: string | null | undefined, alt?: string | null): Photo {
  if (!path || !REAL.test(path)) return { uri: null };
  const base = getEnv().EXPO_PUBLIC_SUPABASE_URL.replace(/\/$/, '');
  // The height is only for choosing: photos are cropped to fit wherever they are shown.
  const size = (width: number) => ({
    uri: `${base}/storage/v1/object/public/stay-photos/${path.replace('.jpg', `-${width}.jpg`)}`,
    width,
    height: (width * 3) / 4,
  });
  const sizes = [size(640), size(1600)];
  return { uri: sizes[1]!.uri, sizes, ...(alt ? { alt } : {}) };
}
