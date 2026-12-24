# 6. Design

Look at `docs/design/screens.png` first. `screens.html` has exact sizes. They are a reference for look and hierarchy. Rebuild them with native components, don't copy the HTML.

## The idea

**As easy to pick up as Airbnb, and better at finding the right place in Nigeria.** Someone who has used Airbnb should know where everything is within seconds. Then Homely does things Airbnb doesn't.

### Keep what people already know

- A search bar at the top of a home screen full of photos
- Large rounded photos you can swipe, with a heart in the corner
- Rows of stays that slide sideways on the home screen
- A floating Map button, and results in a sheet that pulls up over the map with price pins
- A stay page with big photos first, clear sections, and a booking bar fixed at the bottom
- Five tabs at the bottom

### Do these better

| Usual way | Homely |
|---|---|
| Separate steps for where, when and who, then a long filter page | One box. Type it the way you'd say it |
| Hard to see which filters are on | The search bar is a sentence. Tap any part to change it |
| Guess why a result was shown | "Matches your search" gives the reasons on every stay |
| Extra fees can surprise you | Full total wherever dates are known, from the first card to the pay button |
| Power and security buried in a long list | Power comes first on every stay page, and can be asked for in plain words |
| Zero results and a dead end | Says what was relaxed, or what to change |
| Heavy screens on a weak network | Small photos first, last results kept, trips readable offline |

### The one bold thing

Large type with a yellow marker line under each part of the search you can change. Everything else stays quiet and lets the photos stand out.

### Stay our own brand

Familiar layout is fine. Copying the brand is not. Never use Airbnb's name, logo, pink-red colour, font, icons, pictures, wording or feature names, and never build a screen by tracing one of theirs. Our colours come from adire, indigo-dyed cloth, and the yellow of Lagos danfo buses.

## Colour

| Token | Value | Use |
|---|---|---|
| `ink` | `#10183A` | Text |
| `indigo` | `#17255A` | Main buttons, active tab, focus |
| `mid` | `#3F5BA9` | Links |
| `pale` | `#DCE6F5` | Dividers, information panels |
| `mist` | `#F1F4F9` | Quiet fills |
| `danfo` | `#FFC21A` | Marker line, "Matches your search" bar, chosen map pin and the app icon **only** |
| `soft` | `#55607F` | Secondary text |
| `line` | `#7C89AB` | Input borders |
| `white` | `#FFFFFF` | Background |
| `error` | `#B3261E` | Errors, with words, never colour alone |
| `success` | `#1B6B45` | Confirmed state |

Never put yellow text on white. Version one has a light theme only.

## Type

| Font | Use |
|---|---|
| **Anybody** SemiBold | The sentence, screen titles, the request box |
| **Reddit Sans** Regular, SemiBold, Bold | Everything else |

These were chosen after testing twelve fonts. They were the only two with ₦ and every Yoruba letter tested. Check for `₦ ọ ẹ ṣ` before ever changing them. Load them from `@expo-google-fonts/anybody` and `@expo-google-fonts/reddit-sans`.

| Style | Font | Size / line |
|---|---|---|
| Question | Anybody | 34 / 38 |
| Sentence | Anybody | 20 / 28, or 16 / 23 on the map |
| Row title | Anybody | 20 / 24 |
| Title | Anybody | 24 / 29 |
| Heading | Reddit Sans SemiBold | 16 / 21 |
| Body | Reddit Sans | 16 / 23 |
| Small | Reddit Sans | 15 / 21 |
| Tab label | Reddit Sans | 12 / 16 |

Let text grow with the phone's text size setting. Line up money with tabular numbers.

## Space and shape

- Spacing steps: 4, 8, 12, 16, 20, 28, 44. Screen margin 20.
- Corners: 14 for photos, 10 for buttons and inputs, 12 for the request box, 20 for the sentence bar and sheets, fully round for the search bar, pins, hearts and Map button.
- One soft shadow (`0 3 10`, ink at 10%), used only for the search bar and things that float over content. Separate everything else with space, then a `pale` line.
- Left-align text. Touch targets are at least 48 by 48, even when the circle drawn is smaller, like the 36-point heart.
- Stays are photos with text below, with no box around them. Screen margin applies.

## Photos

Photos sell the stay, so they get the most space.

- 4:3 in lists, up to five to swipe, with dots. Square-ish in home rows. Full width on the stay page.
- Load a small blurred preview, then a size that fits the phone. Load the second photo only when the card is on screen.
- Swiping photos must not open the stay or fight with scrolling.
- The drawings in the reference are placeholders for sample stays only.

## Components

`Text` · `Button` (main, quiet, danger, loading) · `IconButton` · `SearchBar` · `RequestBox` · `SentenceBar` · `EditorSheet` · `PhotoSwiper` · `StayCard` · `StayShelf` · `MapButton` · `ResultsSheet` · `FeatureRow` · `BookingBar` · `PricePin` · `PriceBreakdown` · `Notice` (info, warning, error) · `Field` · `Stepper` · `Segmented` · `DateRangePicker` · `EmptyState` · `Skeleton` · `Avatar` · `MessageBubble`

**SentenceBar.** The search bar after a search. Wrapped text with separate pressable parts. The marker line is a flat yellow band behind the lower part of the words, and must follow them when they wrap. Each part is a button to a screen reader: "Price, under ₦150,000 a night. Double tap to change." If wrapped pressable text gives small touch areas, add a "Change search" button that lists every part.

## Movement

Only in answer to a touch: sheets slide up, and a changed part of the sentence redraws its marker once, left to right, in 250 ms. While searching, show the guest's own text and simple placeholders. No entrance animations. Respect the reduced motion setting.

## Words

Plain, short, sentence case. Say what happened and what to do next. Buttons name the action, and it keeps that name all the way through: "Pay ₦313,500 with Paystack", then "Payment received".

| Moment | Words |
|---|---|
| Search bar and request box prompt | Where do you want to stay? |
| Helper | Type it the way you'd say it. English or Pidgin is fine. |
| Follow-up box | Change something, like "add a gym" |
| Home rows | Free this weekend in Lagos. Room for the whole family. |
| Not a search | Tell us about the stay you want, like "studio in Yaba for two nights". |
| Place not covered | We don't have stays in Owerri yet. Try one of these cities. |
| Nothing found | No stay matches all of this. Change one of the yellow parts. |
| Loosened | Nothing matched exactly, so we raised the price limit to ₦180,000. |
| Dates just taken | Someone just booked these dates. Pick other dates to continue. |
| Price changed | The price is now ₦320,000. Check it before you pay. |
| Payment being checked | We're checking your payment. This can take a minute. You can close the app. |
| Paid, but the stay can't be booked | We couldn't book these dates by the time your payment arrived. We're refunding ₦313,500 in full. |
| Offline | You're offline. We'll load this when you're back. |
| No saved stays | Tap the heart on a stay to keep it here. |

Avoid "Oops", "Sorry", exclamation marks, and calling the search "AI". Money is `₦135,000`, short form `₦135k` only on pins. Dates are `25–27 Dec`, with the year if it isn't this year.
