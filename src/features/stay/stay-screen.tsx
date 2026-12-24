// The stay page (docs/07, Stay): photos, facts, "Matches your search", host, description,
// features, approximate map, dates, house rules and cancellation rules, with a fixed booking bar.
// Prices come only from quote_booking(); nothing is added up here.
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { compareDates, todayInLagos } from '@/lib/dates';
import { toPhoto } from '@/lib/photos';
import { colors, hairline, minTouch, screenMargin, space } from '@/theme';
import { useOwnHold } from '@/features/trips/hooks';
import { Alert } from '@/ui/alert';
import { Avatar } from '@/ui/avatar';
import { BookingBar } from '@/ui/booking-bar';
import { Button } from '@/ui/button';
import { DateRangePicker } from '@/ui/date-range-picker';
import type { DateRange } from '@/ui/date-range';
import { EditorSheet } from '@/ui/editor-sheet';
import { EmptyState } from '@/ui/empty-state';
import { FeatureRow } from '@/ui/feature-row';
import { askToSignIn } from '@/features/account/after-sign-in';
import { useSession } from '@/features/account/session';
import { MessageHost } from '@/features/messages/message-host';
import { ReportSheet } from '@/features/messages/report-sheet';
import { isSaved, useSaveToggle } from '@/features/saved/hooks';
import { IconButton } from '@/ui/icon-button';
import { Notice } from '@/ui/notice';
import { PhotoSwiper, type Photo } from '@/ui/photo-swiper';
import { Screen } from '@/ui/screen';
import { Skeleton } from '@/ui/skeleton';
import { Text } from '@/ui/text';
import { useAnnounce } from '@/ui/use-announce';
import { WEB_WIDTH } from '@/ui/use-app-width';

import type { QuoteErrorCode, Stay, StayError } from './api';
import { useAvailable, useQuote, useRefundRules, useStay, useTagLabels, useTaken } from './hooks';
import {
  bookingBar,
  calendarWords,
  datesTaken,
  factsLine,
  houseRules,
  matchesSearch,
  orderFeatures,
  quoteNote,
  refundLines,
  OWN_HOLD_NOTE,
  TAKEN_NOTE,
  whereLine,
  chosenDatesLine,
  noPowerLine,
  type ChosenDates,
} from './present';
import { filtersFromParam, type StayParams } from './stay-params';
import { StayMap } from './stay-map';

const FEATURES_SHOWN = 4;
const DESCRIPTION_LINES = 4;
const NO_NIGHTS: ReadonlySet<string> = new Set();

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

function BackButton() {
  return <IconButton icon="chevron-left" label="Back" onPress={goBack} />;
}

export function StayScreen() {
  const params = useLocalSearchParams<StayParams>();
  const id = params.id ?? '';
  const stay = useStay(id);

  if (stay.data) return <StayPage stay={stay.data} rawFilters={params.filters} />;

  if (stay.isPending && stay.fetchStatus === 'paused') {
    return (
      <Screen header={<BackButton />}>
        <EmptyState
          icon="wifi-off"
          title="No connection"
          message="You're offline. We'll load this stay when you're back."
        />
      </Screen>
    );
  }
  if (stay.isError) {
    const gone = (stay.error as StayError).code === 'not_found';
    return (
      <Screen header={<BackButton />}>
        {gone ? (
          <EmptyState
            icon="home"
            title="This stay isn't available"
            message="The host may have paused it. Go back to keep looking."
            action={{ label: 'Go back', onPress: goBack }}
          />
        ) : (
          <EmptyState
            icon="alert-circle"
            title="This stay didn't load"
            message="Something went wrong on our side. Try again in a moment."
            action={{ label: 'Try again', onPress: () => void stay.refetch() }}
          />
        )}
      </Screen>
    );
  }
  return (
    <Screen header={<BackButton />}>
      <View accessible accessibilityLabel="Loading this stay" style={styles.loading}>
        <Skeleton height={240} />
        <Skeleton height={28} />
        <Skeleton height={20} />
        <Skeleton height={120} />
      </View>
    </Screen>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text variant="title" accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

function StayPage({ stay, rawFilters }: { stay: Stay; rawFilters: string | undefined }) {
  const today = todayInLagos();
  const { session, keptUserId } = useSession();
  const filters = useMemo(() => filtersFromParam(rawFilters), [rawFilters]);
  const [dates, setDates] = useState<ChosenDates | null>(() =>
    filters?.check_in && filters.check_out
      ? { checkIn: filters.check_in, checkOut: filters.check_out }
      : null,
  );
  const [picking, setPicking] = useState(false);
  const [draft, setDraft] = useState<DateRange>({});
  const [restarted, setRestarted] = useState(false);
  const calendarHint = calendarWords(draft, restarted, stay, today);
  useAnnounce(picking && draft.checkIn && !draft.checkOut ? calendarHint : undefined);
  const [allFeatures, setAllFeatures] = useState(false);
  const [fullDescription, setFullDescription] = useState(false);
  // Measured from a hidden full copy, so "Read more" shows whenever the text is really cut.
  const [descriptionLines, setDescriptionLines] = useState(0);
  /** The photo opened full screen, or null. */
  const [photosOpen, setPhotosOpen] = useState<number | null>(null);
  const heart = useSaveToggle();

  const guests = filters?.guests ?? 1;
  const tags = useTagLabels();
  const rules = useRefundRules();
  const taken = useTaken(stay.id, today, true);
  const takenSet = useMemo(() => new Set(taken.data ?? []), [taken.data]);
  const isTaken = dates !== null && datesTaken(dates, takenSet);
  const hold = useOwnHold(session?.user.id, stay.id, isTaken ? dates : null);
  const searchedDates =
    filters?.check_in && filters.check_out
      ? { checkIn: filters.check_in, checkOut: filters.check_out }
      : null;
  const available = useAvailable(stay.id, searchedDates);
  // Wait for the taken nights, so a price is never asked for dates that are already gone.
  const quote = useQuote(stay.id, dates, guests, !taken.isPending && !isTaken);
  const searchQuote = useQuote(stay.id, searchedDates, guests, filters?.total_max_kobo != null);

  const labels = tags.data?.labels ?? {};
  const placeName =
    filters?.place_slugs.length && stay.placeChain.some((p) => filters.place_slugs.includes(p.slug))
      ? stay.areaName
      : null;
  const matches = matchesSearch(stay, filters, {
    placeName,
    available: available.data ?? null,
    totalKobo: searchQuote.data?.total_kobo ?? null,
    labels,
    today,
  });
  const features = tags.data
    ? orderFeatures(stay.tags, filters?.amenities ?? [], labels, tags.data.amenities)
    : [];
  const shownFeatures = allFeatures ? features : features.slice(0, FEATURES_SHOWN);

  const bar = bookingBar(stay, dates, isTaken ? null : (quote.data ?? null), today);
  const quoteError = quote.isError ? (quote.error as StayError<QuoteErrorCode>).code : null;
  // With no connection TanStack pauses requests; say so instead of waiting quietly.
  const offline = [quote, taken, rules, tags].some((q) => q.fetchStatus === 'paused');
  const waiting = dates !== null && !isTaken && !quoteError && !quote.data && !offline;
  const barNote = isTaken
    ? hold
      ? OWN_HOLD_NOTE
      : TAKEN_NOTE
    : quoteError
      ? quoteNote(quoteError, stay)
      : offline && dates
        ? "You're offline. We'll get the price when you're back."
        : undefined;
  // What the bar's button does depends on what is wrong.
  const action: { label: string; run: () => void; disabled?: boolean } = hold
    ? {
        label: 'Finish paying',
        run: () => router.push({ pathname: '/trip/[id]', params: { id: hold.id } }),
      }
    : !dates || isTaken || quoteError === 'invalid_nights' || quoteError === 'invalid_dates'
      ? { label: 'Choose dates', run: openCalendar }
      : quoteError === 'unavailable'
        ? { label: 'Try again', run: () => void quote.refetch() }
        : quoteError
          ? { label: bar.actionLabel, run: () => undefined, disabled: true }
          : { label: bar.actionLabel, run: onBook, disabled: !bar.canBook };
  useAnnounce(barNote);

  const photos: Photo[] =
    stay.photos.length > 0 ? stay.photos.map((p) => toPhoto(p.path, p.alt)) : [{ uri: null }];
  const host = stay.host?.first_name ?? null;
  const [reporting, setReporting] = useState(false);
  const longDescription = descriptionLines > DESCRIPTION_LINES;

  function openCalendar() {
    setDraft(dates ? { checkIn: dates.checkIn, checkOut: dates.checkOut } : {});
    setRestarted(false);
    setPicking(true);
  }

  function onBook() {
    // Only with dates and a total from quote_booking(). The hold starts on the pay screen.
    if (!bar.canBook || !dates) return;
    const href = {
      pathname: '/book/[id]' as const,
      params: {
        id: stay.id,
        check_in: dates.checkIn,
        check_out: dates.checkOut,
        guests: String(guests),
      },
    };
    // Signed in but offline: the booking page says so, rather than asking to sign in again.
    if (session || keptUserId) router.push(href);
    else askToSignIn(() => router.push(href));
  }

  const saved = Boolean(isSaved(heart.savedIds, stay.id));

  async function share() {
    const url = Linking.createURL(`/stay/${stay.id}`);
    // Browsers without a share menu, such as Chrome on a Mac: copy the link instead.
    if (Platform.OS === 'web' && !navigator.share) {
      const copied = await navigator.clipboard?.writeText(url).then(
        () => true,
        () => false,
      );
      Alert.alert(copied ? 'Link copied' : 'Link to this stay', copied ? undefined : url);
      return;
    }
    try {
      await Share.share({ message: `${stay.title} on Homely\n${url}` });
    } catch {
      // Closing the share sheet is not an error worth showing.
    }
  }

  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View>
          {/* Back, Share and Save come first for screen readers, and are drawn over the photos. */}
          <SafeAreaView edges={['top']} style={styles.photoBar} pointerEvents="box-none">
            <IconButton icon="chevron-left" label="Back" variant="floating" onPress={goBack} />
            <View style={styles.photoActions}>
              <IconButton
                icon="share"
                label="Share this stay"
                variant="floating"
                onPress={() => void share()}
              />
              <IconButton
                icon="heart"
                label={saved ? `Remove ${stay.title} from saved` : `Save ${stay.title}`}
                variant="floating"
                selected={saved}
                onPress={() => heart.toggle(stay.id, !saved)}
              />
            </View>
          </SafeAreaView>
          <PhotoSwiper
            photos={photos}
            all
            title={stay.title}
            aspectRatio={4 / 3}
            onPress={setPhotosOpen}
          />
        </View>

        <View style={styles.body}>
          {offline ? (
            <Notice
              tone="warning"
              title="No connection"
              messages="You're offline. We'll load prices, free nights and rules when you're back."
            />
          ) : null}
          {stay.is_sample ? (
            <Notice
              tone="warning"
              title="Sample stay"
              messages="For testing only. It isn't a real place, and real guests never see it."
            />
          ) : null}

          <View style={styles.head}>
            <Text variant="title" accessibilityRole="header">
              {stay.title}
            </Text>
            <Text color="soft">{whereLine(stay.property_type, stay.placeChain)}</Text>
            <Text>{factsLine(stay)}</Text>
          </View>

          {matches.length > 0 ? (
            <View style={styles.matches}>
              <Text variant="heading" accessibilityRole="header">
                Matches your search
              </Text>
              {matches.map((m) => (
                <Text key={m}>{m}</Text>
              ))}
            </View>
          ) : null}

          {host ? (
            <View style={styles.host} accessible accessibilityLabel={`Hosted by ${host}`}>
              <Avatar name={host} photoUri={null} />
              <Text variant="heading" style={styles.hostName}>
                Hosted by {host}
              </Text>
            </View>
          ) : null}
          {host ? (
            <MessageHost listingId={stay.id} host={host} label={`Ask ${host} a question`} />
          ) : null}

          <View style={styles.gap}>
            <View>
              <Text numberOfLines={fullDescription ? undefined : DESCRIPTION_LINES}>
                {stay.description}
              </Text>
              <Text
                style={styles.measure}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                onTextLayout={(e) => setDescriptionLines(e.nativeEvent.lines.length)}
              >
                {stay.description}
              </Text>
            </View>
            {longDescription ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={fullDescription ? 'Show less' : 'Read more'}
                onPress={() => setFullDescription((v) => !v)}
                style={styles.link}
              >
                <Text variant="heading" color="mid">
                  {fullDescription ? 'Show less' : 'Read more'}
                </Text>
              </Pressable>
            ) : null}
          </View>

          <Section title="What you'll have">
            {noPowerLine(stay.tags) ? (
              <FeatureRow icon="zap-off" title={noPowerLine(stay.tags)!} />
            ) : null}
            {shownFeatures.map((f) => (
              <FeatureRow key={f.slug} icon={f.icon} title={f.label} />
            ))}
            {features.length > FEATURES_SHOWN ? (
              <Button
                variant="quiet"
                label={allFeatures ? 'Show fewer' : `Show all ${features.length} features`}
                onPress={() => setAllFeatures((v) => !v)}
              />
            ) : null}
            {tags.isPending && !offline ? <Skeleton height={96} /> : null}
            {tags.isError ? (
              <>
                <Text color="soft">We couldn&apos;t load the features.</Text>
                <Button variant="quiet" label="Try again" onPress={() => void tags.refetch()} />
              </>
            ) : null}
          </Section>

          <Section title="Where you'll be">
            <StayMap lat={stay.public_lat} lng={stay.public_lng} area={stay.areaName} />
          </Section>

          <Section title="Dates">
            <Text>{chosenDatesLine(dates, today)}</Text>
            {taken.isError ? (
              <Text color="soft">
                We couldn&apos;t check which nights are free. You can still choose dates.
              </Text>
            ) : null}
            <Button
              variant="quiet"
              icon="calendar"
              label={dates ? 'Change dates' : 'Choose dates'}
              onPress={openCalendar}
            />
          </Section>

          <Section title="House rules">
            {houseRules(stay).map((r) => (
              <Text key={r}>{r}</Text>
            ))}
          </Section>

          <Section title="Cancelling">
            {rules.data ? (
              refundLines(dates?.checkIn ?? null, today, rules.data).map((l) => (
                <Text key={l}>{l}</Text>
              ))
            ) : rules.isError ? (
              <>
                <Text color="soft">We couldn&apos;t load the cancellation rules.</Text>
                <Button variant="quiet" label="Try again" onPress={() => void rules.refetch()} />
              </>
            ) : (
              <Skeleton height={60} />
            )}
            <Text variant="small" color="soft">
              From check-in day, contact support to cancel.
            </Text>
          </Section>

          <Button
            label="Report this stay"
            icon="flag"
            variant="quiet"
            fullWidth
            onPress={() => {
              if (session) setReporting(true);
              else askToSignIn(() => setReporting(true));
            }}
          />
        </View>
      </ScrollView>

      <BookingBar
        // With dates chosen, never a price that isn't the full total.
        price={waiting ? 'Getting the total' : bar.price}
        caption={waiting ? 'All fees included' : bar.caption}
        actionLabel={action.label}
        onAction={action.run}
        disabled={action.disabled}
        loading={waiting || (dates !== null && !isTaken && !quoteError && quote.isFetching)}
        note={barNote}
      />

      {session ? (
        <ReportSheet
          visible={reporting}
          onClose={() => setReporting(false)}
          userId={session.user.id}
          target={{ listing_id: stay.id }}
          title="Report this stay"
        />
      ) : null}

      <EditorSheet
        visible={picking}
        onClose={() => setPicking(false)}
        title="Choose dates"
        description={calendarHint}
        primaryLabel="Use these dates"
        primaryDisabled={!draft.checkIn || !draft.checkOut}
        onPrimary={() => {
          if (draft.checkIn && draft.checkOut)
            setDates({ checkIn: draft.checkIn, checkOut: draft.checkOut });
          setPicking(false);
        }}
        removeLabel={dates ? 'Clear dates' : undefined}
        onRemove={() => {
          setDates(null);
          setPicking(false);
        }}
        snapPoints={['full']}
      >
        <DateRangePicker
          value={draft}
          onChange={(next) => {
            // A check-out that isn't possible starts again from that day. An earlier day is
            // just a new check-in, so nothing went wrong.
            setRestarted(
              Boolean(
                draft.checkIn &&
                !draft.checkOut &&
                next.checkIn &&
                !next.checkOut &&
                compareDates(next.checkIn, draft.checkIn) > 0,
              ),
            );
            setDraft(next);
          }}
          today={today}
          unavailable={taken.data ? takenSet : NO_NIGHTS}
          maxNights={stay.max_nights}
          minNights={stay.min_nights}
        />
      </EditorSheet>

      <Modal
        visible={photosOpen !== null}
        animationType="fade"
        onRequestClose={() => setPhotosOpen(null)}
      >
        <SafeAreaView style={styles.full}>
          <View style={styles.fullBar}>
            <IconButton
              icon="x"
              label="Close photos"
              variant="floating"
              onPress={() => setPhotosOpen(null)}
            />
          </View>
          <View style={styles.fullPhotos}>
            <PhotoSwiper
              photos={photos}
              all
              fit="contain"
              initialIndex={photosOpen ?? 0}
              title={stay.title}
              aspectRatio={3 / 4}
            />
          </View>
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.white },
  scroll: { paddingBottom: space.xxxl },
  loading: { gap: space.l },
  photoBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: space.m,
    paddingTop: space.s,
    zIndex: 1,
  },
  photoActions: { flexDirection: 'row' },
  body: { paddingHorizontal: screenMargin, paddingTop: space.xl, gap: space.xxl },
  head: { gap: space.xs },
  matches: {
    gap: space.xs,
    paddingLeft: space.m,
    borderLeftWidth: 4,
    borderLeftColor: colors.danfo,
  },
  host: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingVertical: space.m,
    borderTopWidth: hairline,
    borderBottomWidth: hairline,
    borderColor: colors.pale,
  },
  hostName: { flexShrink: 1 },
  gap: { gap: space.s },
  measure: { position: 'absolute', opacity: 0, left: 0, right: 0 },
  link: { minHeight: minTouch, justifyContent: 'center', alignSelf: 'flex-start' },
  section: { gap: space.m },
  full: { flex: 1, backgroundColor: colors.ink },
  fullBar: { flexDirection: 'row', paddingHorizontal: space.m },
  fullPhotos: {
    flex: 1,
    justifyContent: 'center',
    // Phone-wide in a wide browser window, or the photos are taller than it.
    ...(Platform.OS === 'web' && { width: '100%', maxWidth: WEB_WIDTH, alignSelf: 'center' }),
  },
});
