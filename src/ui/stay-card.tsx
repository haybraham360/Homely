import { Pressable, StyleSheet, View } from 'react-native';

import { colors, radius, space } from '@/theme';

import { PhotoSwiper, type Photo } from './photo-swiper';
import { Text } from './text';

export type StayCardData = {
  id: string;
  title: string;
  /** Area, then the features that were asked for: "Lekki Phase 1. 24-hour power, pool, sleeps 4". */
  details: string;
  photos: Photo[];
  /** Already formatted with formatNaira, such as "₦313,500". */
  price: string;
  /** "for 2 nights, all fees included", "total" or "a night". */
  priceCaption: string;
  saved?: boolean;
  /** Development only. Real guests never see sample stays. */
  sample?: boolean;
};

type Props = {
  stay: StayCardData;
  onPress: () => void;
  onToggleSave?: () => void;
  /** 'large' for result lists, 'compact' for home rows. */
  size?: 'large' | 'compact';
  /** False while the card is off screen, so only its first photo loads. */
  active?: boolean;
  /** Photo width divided by height, when the usual one is too tall. */
  photoRatio?: number;
};

/** Photos with text below, no box around them. */
export function StayCard({
  stay,
  onPress,
  onToggleSave,
  size = 'large',
  active = true,
  photoRatio,
}: Props) {
  const compact = size === 'compact';
  const words = [
    stay.sample ? 'Sample stay' : null,
    stay.title,
    stay.details,
    `${stay.price} ${stay.priceCaption}`,
  ]
    .filter(Boolean)
    .join('. ');

  return (
    <View style={styles.card}>
      <PhotoSwiper
        photos={stay.photos}
        title={stay.title}
        aspectRatio={photoRatio ?? (compact ? 1.15 : 4 / 3)}
        active={active}
        swipe={!compact}
        onPress={onPress}
        saved={stay.saved}
        onToggleSave={onToggleSave}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={words}
        accessibilityHint="Opens the stay"
        onPress={onPress}
        style={styles.text}
      >
        {stay.sample ? (
          <View style={styles.sample}>
            <Text variant="smallStrong" color="ink">
              Sample stay
            </Text>
          </View>
        ) : null}
        <Text variant="heading" numberOfLines={compact ? 2 : undefined}>
          {stay.title}
        </Text>
        <Text variant="small" color="soft" numberOfLines={compact ? 2 : undefined}>
          {stay.details}
        </Text>
        <Text variant="body">
          <Text variant="bodyStrong" tabular>
            {stay.price}
          </Text>{' '}
          {stay.priceCaption}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.m },
  text: { gap: 2 },
  sample: {
    alignSelf: 'flex-start',
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderStyle: 'dashed',
    borderRadius: radius.button,
    paddingHorizontal: space.s,
    marginBottom: space.xs,
  },
});
