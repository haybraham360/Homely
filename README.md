# Homely

**Find a short stay in Nigeria by saying what you want.**

Most booking apps make you tick boxes. With Homely you type a sentence, the way you would text a friend:

> quiet 2-bedroom in Lekki this weekend, constant light, no pass 150k

Homely works out the place, dates, budget and must-haves, shows you what it understood, and lists stays that fit. If it got something wrong, tap that part of the sentence and change it. English, Pidgin or a mix all work.

![Homely's main screens](docs/design/screens.png)

## What the app does

- **Search in your own words**, then see the results as a list or on a map
- **Stay pages** with the full price from the start, free dates and cancellation rules
- **Saved stays**, so you can come back to the ones you like
- **Booking** with a 15-minute hold while you pay through Paystack
- **Trips** with the address, check-in details and refunds
- **Messages** between guest and host
- **Hosting**, where hosts see their bookings and money, and block dates

> **Homely is still being built.** It isn't in the app stores yet, and the 26 stays you'll see are made up for testing. Payments work only with Paystack's test keys for now.

## Run it on your computer

You don't need to know the whole project to try it. Set aside about half an hour the first time; most of it is downloading.

### 1. Install these first

| Tool | Why you need it |
|---|---|
| [Node.js](https://nodejs.org) version 24 | Runs the project's commands |
| [Git](https://git-scm.com) | Downloads the code |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | Runs the test database. Open it and leave it running |
| **Expo Go** on your phone, from the App Store or Play Store | Shows the app while you work on it |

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

### 4. Add your settings

The app's settings live in two small files that stay on your computer. Git ignores both.

**For the app:** copy the example file, then open `.env.local` and fill in the first two lines.

```bash
cp .env.example .env.local
npx supabase status
```

The second command shows the values:

- `EXPO_PUBLIC_SUPABASE_URL` is the API address, `http://127.0.0.1:54321`. **On a real phone,** swap `127.0.0.1` for your computer's address on your Wi-Fi, such as `http://192.168.1.20:54321`. To your phone, `127.0.0.1` means the phone itself.
- `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is the *publishable* key. Never put the *secret* key here.

**For the server:** create `supabase/functions/.env` with these two lines.

```
SEARCH_DAILY_LIMIT=1000
IP_HASH_SALT=any-long-random-text
```

That is enough for search to work, using a simple built-in reader. For better understanding of longer sentences, add an `ANTHROPIC_API_KEY`, which costs a little for each search. To try payments, add a Paystack **test** key as `PAYSTACK_SECRET_KEY`.

### 5. Start the app

Use two terminal windows.

```bash
# Window 1: the server that answers searches
npx supabase functions serve --env-file supabase/functions/.env
```

```bash
# Window 2: the app
npm start
```

Scan the QR code with your phone: the Camera app on iPhone, or Expo Go on Android. Your phone and computer must be on the same Wi-Fi.

To sign in, enter any email address. No real email is sent: the code shows up at <http://127.0.0.1:54324> on your computer.

## If something goes wrong

| What you see | Try this |
|---|---|
| "Cannot connect to the Docker daemon" | Open Docker Desktop, wait until it says it's running, then try again |
| The app opens, but no stays show | Check that both windows from step 5 are running, and that `.env.local` has your computer's Wi-Fi address |
| You changed `.env.local` and nothing happened | Stop the app with `Ctrl + C` and run `npm start` again |
| "Something went wrong" after scanning | Update Expo Go to its newest version |
| The sample stays are gone | Run `npm run seed` again |

## Handy commands

| Command | What it does |
|---|---|
| `npm start` | Starts the app |
| `npm run demo` | Starts everything at once, with pretend payments, so you can try booking and cancelling on your phone |
| `npm run db:start` and `npm run db:stop` | Starts and stops the test database |
| `npm run seed` | Puts the sample stays back |
| `npm test` | Runs the app's tests |
| `npm run check` | Runs every check. Do this before sharing a change |
| `npm run import:stays -- --file stays.csv --dry-run` | Checks a spreadsheet of real stays without saving anything |

## Find your way around

| Folder | What's inside |
|---|---|
| `app/` | One small file for each screen's address |
| `src/features/` | The screens themselves, grouped by topic: search, stay, booking, trips and so on |
| `src/ui/` | Shared building blocks, such as buttons and cards |
| `supabase/` | The database and the server code |
| `data/` | Places, holidays and the sample stays |
| `docs/` | How everything is meant to work |

It's built with [Expo](https://docs.expo.dev) and React Native for the app, [Supabase](https://supabase.com/docs) for the database and server, and [Paystack](https://paystack.com/docs) for payments. All the code is TypeScript, apart from the database, which uses SQL.

**New here?** Read these three in order: [what we're building](docs/01-product.md), [how the parts fit together](docs/02-architecture.md), and [every screen](docs/07-screens.md). [PROGRESS.md](PROGRESS.md) shows what is finished and what comes next.

## Three rules to remember

1. **Keep secret keys out of the code.** They belong only in `supabase/functions/.env`, never in the app, a chat or a commit.
2. **Never take real money for a sample stay.** They don't exist. The live app hides them, and [the launch list](docs/12-launch.md) must be finished first.
3. **Don't change an old database file** in `supabase/migrations/`. Add a new one instead.

## Want to change something?

Make a branch, keep the change small, and run `npm run check` before you open a pull request. If you're not sure where to start, open an issue and ask.
