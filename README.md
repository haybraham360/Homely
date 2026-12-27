<img src="docs/design/icon.png" alt="" width="96">

# Homely

[![Check](https://github.com/haybraham360/Homely/actions/workflows/check.yml/badge.svg)](https://github.com/haybraham360/Homely/actions/workflows/check.yml)

**Find a short stay in Nigeria by saying what you want.**

**[Try the live demo](https://homely-demo.vercel.app)**: tap "Try it as a guest" when it asks you to sign in. No email, no card, no real money. The live demo searches with the simpler reader, not Claude, so plain requests work best.

**[Download the Android app](https://github.com/haybraham360/Homely/releases/download/android-demo-2/homely-demo.apk)** (APK, 89 MB, Android 7 or newer): the same demo as an app. It's a first test version and isn't in the Play Store, so Android will ask you to allow the install.

Most booking apps make you tick boxes. With Homely you type a sentence, the way you would text a friend:

> I wan stay for Lekki, 2 room, make e no pass 100k

Homely works out the place, dates, budget and must-haves, shows you what it understood, and lists stays that fit. If it got something wrong, tap that part of the sentence and change it. English, Pidgin or a mix all work.

![Three screens of the Homely app: the home screen, the results for a two-bedroom in Lekki with a pool, and a stay's page with its total price](docs/design/app.png)

_The app itself, running on a computer with the sample stays. [See the designs it was built from](docs/design/screens.png)._

Homely is a portfolio project. It has 26 made-up stays and pretend payments, so you can search, book and cancel without an account or a card. It's built for iPhone and Android, and has been tried on an iPhone and a Samsung Galaxy S21 Ultra.

## What you can do in it

- **Search in your own words**, then see the results as a list or on a map
- **Look at a stay**, with the full price from the start, free dates and cancellation rules
- **Save stays** to come back to
- **Book**, with the dates held for 15 minutes while you pay
- **Open your trip** for the address and check-in details, even with no network
- **Cancel**, and see exactly how much you get back before you confirm
- **Message** the host
- **Host**: see your bookings and earnings, and block dates

## What makes it interesting

**The AI only reads. It never answers.** Claude turns a sentence into filters, such as "2 bedrooms, under ₦100,000". An ordinary database search then finds the stays, so the AI can't invent a stay, a price or a free date. If the AI is off or too slow, a simpler reader takes over and search keeps working. → [How search works](docs/03-search.md)

**Two people can't book the same night.** The database itself refuses overlapping bookings, even when two people tap at the same moment. The tests try exactly that. → [How bookings work](docs/08-bookings-payments.md)

**Coming back from the payment page proves nothing.** A booking is confirmed only after our server asks the payment company and the amount matches. Refunds are sent once, even if an answer gets lost on the way.

**Money is never rounded by accident.** Every amount is a whole number of kobo and is worked out in the database, never in the app.

**Private things stay private.** The exact address and the host's phone number appear only once a booking is paid for. Until then the map shows an approximate place. → [Security and privacy](docs/10-security-privacy.md)

**It's made for real networks.** Trips open offline, unsent messages wait and go by themselves, and every screen says so when the connection drops.

More than 1,500 automatic tests check all this on every change. The reasons behind each choice are in the [decision log](docs/13-decisions.md).

### Built with

| Part                   | Tools                                                                                        |
| ---------------------- | -------------------------------------------------------------------------------------------- |
| App                    | [Expo](https://docs.expo.dev), React Native, TypeScript                                      |
| Maps                   | Google Maps on phones, [Leaflet](https://leafletjs.com) with OpenStreetMap in a browser      |
| Database and server    | [Supabase](https://supabase.com/docs): Postgres, sign-in, live messages and server functions |
| Understanding searches | Claude, through Anthropic's API                                                              |
| Payments               | [Paystack](https://paystack.com/docs), or the built-in pretend one                           |

## Try it on your phone

You don't need to know the whole project. Set aside about half an hour the first time; most of it is downloading. These steps are written for a Mac.

### 1. Install these first

| Tool                                                              | Why you need it                                      |
| ----------------------------------------------------------------- | ---------------------------------------------------- |
| [Node.js](https://nodejs.org) version 24                          | Runs the project's commands                          |
| [Git](https://git-scm.com)                                        | Downloads the code                                   |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | Runs the test database. Open it and leave it running |
| **Expo Go** on your phone, from the App Store or Play Store       | Opens the app                                        |

### 2. Get the code

```bash
git clone https://github.com/haybraham360/Homely.git
cd Homely
npm install
```

### 3. Start the database and add the sample stays

```bash
npm run db:start
npm run seed
```

The first start downloads a few gigabytes. Later starts are much quicker.

### 4. Start the demo

```bash
npm run demo
```

Put your phone on the same Wi-Fi as your computer, then scan the QR code: with the Camera app on iPhone, or Expo Go on Android. Use your home Wi-Fi, never a public one.

No phone nearby? Open the same address in Chrome on your computer: `http://` followed by your computer's Wi-Fi address and `:8081`. The demo prints that Wi-Fi address with its test inbox. Use that and not `localhost`, or booking won't work.

### 5. Have a look around

1. Search for something, such as `2 bedroom in Lekki under 150k`.
2. Open a stay, pick your dates and book it.
3. Sign in with `guest@sample.homely.test` and the password `homely-demo`.
4. Tap **Pay (pretend)**. No real money moves.
5. Find your booking under **Trips**, then try cancelling it.

Press `Ctrl + C` to stop.

The demo reads searches with the simpler built-in reader, because Claude needs a paid key. To use Claude, see the next part.

## Work on the code

The demo needs no settings. To start each part yourself, or use your own keys, you need two small files. They stay on your computer, and Git ignores both.

**For the app:** copy the example file, then open `.env.local` and fill in the first two lines.

```bash
cp .env.example .env.local
npx supabase status
```

The second command shows the values:

- `EXPO_PUBLIC_SUPABASE_URL` is the API address, `http://127.0.0.1:54321`. **On a real phone,** swap `127.0.0.1` for your computer's address on your Wi-Fi, such as `http://192.168.1.20:54321`. To your phone, `127.0.0.1` means the phone itself.
- `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is the _publishable_ key. Never put the _secret_ key here.

**For the server:** create `supabase/functions/.env` with these two lines.

```
SEARCH_DAILY_LIMIT=1000
IP_HASH_SALT=any-long-random-text
```

Add an `ANTHROPIC_API_KEY` to read searches with Claude, which costs a little each time. Add a Paystack **test** key as `PAYSTACK_SECRET_KEY` to try Paystack's own payment page.

Then use two terminal windows:

```bash
# Window 1: the server
npx supabase functions serve --env-file supabase/functions/.env
```

```bash
# Window 2: the app
npm start
```

You can sign in with any email address. No real email is sent: the code shows up at <http://127.0.0.1:54324> on your computer.

## If something goes wrong

| What you see                                  | Try this                                                                                                                                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Cannot connect to the Docker daemon"         | Open Docker Desktop, wait until it says it's running, then try again                                                                                                                        |
| The app opens, but no stays show              | Check that your phone is on the same Wi-Fi as your computer. If you started each part yourself, check that both windows are running and that `.env.local` has your computer's Wi-Fi address |
| You changed `.env.local` and nothing happened | Stop the app with `Ctrl + C` and run `npm start` again                                                                                                                                      |
| "Something went wrong" after scanning         | Update Expo Go to its newest version                                                                                                                                                        |
| The sample stays are gone                     | Run `npm run seed` again                                                                                                                                                                    |

## Handy commands

| Command                                              | What it does                                               |
| ---------------------------------------------------- | ---------------------------------------------------------- |
| `npm run demo`                                       | Starts everything at once, with pretend payments           |
| `npm start`                                          | Starts only the app                                        |
| `npm run db:start` and `npm run db:stop`             | Starts and stops the test database                         |
| `npm run seed`                                       | Puts the sample stays back                                 |
| `npm test`                                           | Runs the app's tests                                       |
| `npm run check`                                      | Runs every check. Do this before sharing a change          |
| `npm run online:demo`                                | Puts the demo online ([guide](docs/online-demo.md))        |
| `npm run import:stays -- --file stays.csv --dry-run` | Checks a spreadsheet of real stays without saving anything |

## Find your way around

| Folder          | What's inside                                                                    |
| --------------- | -------------------------------------------------------------------------------- |
| `app/`          | One small file for each screen's address                                         |
| `src/features/` | The screens themselves, grouped by topic: search, stay, booking, trips and so on |
| `src/ui/`       | Shared building blocks, such as buttons and cards                                |
| `supabase/`     | The database and the server code                                                 |
| `data/`         | Places, holidays and the sample stays                                            |
| `docs/`         | How everything is meant to work                                                  |

**New here?** Read these three in order: [what we're building](docs/01-product.md), [how the parts fit together](docs/02-architecture.md), and [every screen](docs/07-screens.md). [PROGRESS.md](PROGRESS.md) shows what is finished and what comes next.

## Three rules to remember

1. **Keep secret keys out of the code.** They belong only in `supabase/functions/.env`, never in the app, a chat or a commit.
2. **Never take real money for a sample stay.** They don't exist. Their photos are free stock photos (CC0) of other places; [data/sample-photos.json](data/sample-photos.json) lists where each came from.
3. **Don't change an old database file** in `supabase/migrations/`. Add a new one instead.

## Want to change something?

Make a branch, keep the change small, and run `npm run check` before you open a pull request. If you're not sure where to start, open an issue and ask.
