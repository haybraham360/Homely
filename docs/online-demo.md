# Putting the demo online

The online demo is the web version, with sample stays and pretend payments. Visitors tap "Try it as a guest": no email, no card, no real money. It costs nothing on Supabase's and Vercel's free plans.

Give it a Supabase project of its own. Never use one that holds real stays: the setup refuses to.

## 1. Supabase

1. In [Supabase](https://supabase.com/dashboard), make a new, empty project called `homely-demo`.
2. In **Authentication**, then **Sign In / Providers**, turn on **Allow anonymous sign-ins**. That is what "Try it as a guest" uses.
3. In your own terminal, in the project folder, sign in:

   ```bash
   npx supabase login
   ```

## 2. Set the project up

Choose the website's address first, such as `https://homely-demo.vercel.app`. This line only looks, and changes nothing:

```bash
npm run online:demo -- --project homely-demo --web https://homely-demo.vercel.app
```

If it says the project is safe to use, run the same line again with `--yes` at the end. It adds the tables, the server functions, their settings and the 26 sample stays, then prints three settings for the website. It is safe to run again, and you run it again after changing the server's code.

## 3. Vercel

1. In [Vercel](https://vercel.com/new), import this GitHub repository. `vercel.json` already says how to build it.
2. Under **Environment Variables**, add the three settings from step 2. They are safe to be seen.
3. Press **Deploy**. From then on, every push to `main` updates the website.

If Vercel gives you a different address from the one you chose, run step 2 again with the real one. The server only answers that address.

## 4. The Android app

The same demo as an app to download and install. Expo builds it on its own computers, with a free account.

```bash
npx eas-cli login
npx eas-cli build --platform android --profile demo
```

When it finishes, Expo gives a link to the `.apk` file. `eas.json` holds its settings, the same three as the website's. It isn't updated by a push: build it again after changing the app.

## Good to know

- Supabase pauses a free project after about a week without visitors. Open the dashboard and press **Restore**.
- Guest accounts, with their bookings and phone numbers, are removed after two days. The app says a made-up phone number is fine.
- To take it offline, delete the Vercel project and the Supabase project.
