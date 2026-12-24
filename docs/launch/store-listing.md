# Store listing

Words and answers for Google Play and the App Store. The limits are from memory of the store forms, so check them when you fill them in. Don't name another booking company anywhere, including in keywords and pictures (docs/12).

## Words

**Name** (30 characters at most): `Homely: stays in Nigeria`

**Short line** (Play, 80 at most; for Apple's subtitle, 30 at most, use the second)

- `Say what you want. Find a short stay in Nigeria, with the full price up front.`
- `Say it. Find it. Book it.`

**Description**

> Find a short stay in Nigeria by saying what you want.
>
> Type it the way you'd text a friend: "quiet 2-bedroom in Lekki this weekend, constant light, no pass 150k". English, Pidgin or a mix all work. Homely shows what it understood, and you can tap any part to change it.
>
> • See the full price from the start
> • Look for what matters here: power, security, parking and more
> • Browse as a list or on a map
> • Message the host before you book
> • Pay safely through Paystack
> • See exactly what you get back before you cancel
> • Open your trip's address without internet
>
> Homely is starting in [city]. More places are coming.

**Apple keywords** (100 at most, commas between): `shortlet,apartment,lekki,lagos,abuja,ikoyi,booking,holiday,weekend,rent,house,travel`
Leave out any city where we have no stays.

**Category:** Travel. **Age:** 18 and over to book; answer the content questions truthfully, including that people can message each other.

## Pictures

Real screens from the release build, with real stays whose hosts agreed. Never the sample stays.

1. A typed search and its results: "Say what you want"
2. The yellow parts being changed: "Fix any part with a tap"
3. A stay with its total: "The full price, from the start"
4. The map: "See what's nearby"
5. A trip with its address hidden or made up: "Everything for your trip"

## Privacy answers

The same facts as [the privacy policy](privacy-policy.md). If one changes, change both.

| Data                                           | Collected                | Linked to the person | Used for                                          |
| ---------------------------------------------- | ------------------------ | -------------------- | ------------------------------------------------- |
| Name, email, phone                             | Yes                      | Yes                  | Running the app, contacting them                  |
| Messages                                       | Yes                      | Yes                  | Running the app, safety                           |
| Saved stays                                    | Yes                      | Yes                  | Running the app                                   |
| Reports, and people you block                  | Yes                      | Yes                  | Safety                                            |
| Internet address and kind of phone, at sign-in | Yes                      | Yes                  | Security. Check how each form wants this declared |
| Purchases (bookings)                           | Yes                      | Yes                  | Running the app                                   |
| Card details                                   | By Paystack, never by us |                      |                                                   |
| Search text                                    | Yes                      | No                   | Running the app, improving search                 |
| Crash reports                                  | Yes                      | No                   | Fixing the app                                    |
| Notification address                           | Yes                      | Yes                  | Notifications                                     |
| Location                                       | No                       |                      |                                                   |
| Adverts or tracking                            | None                     |                      |                                                   |

- **Encrypted on the way:** yes.
- **People can ask for deletion:** yes, in the app under Account. Google also wants a web page that explains it: [address].

## For the reviewer

- **Signing in** uses a code sent by email, which a reviewer can't receive. So one account of ours has a password:
  1. Choose an address used for nothing else, and put it in `EXPO_PUBLIC_REVIEW_EMAIL` before building the app. It isn't secret.
  2. Run `npm run reviewer -- open --email <address> --project <name>` yourself, not through Claude Code, because it shows the password.
  3. Put the address and password in each store's sign-in form, and nowhere else. Add: "Type this email under Sign in, and the app asks for the password."
  4. When the review ends, run the same with `close`. Open it again for the next version. A new password replaces the old one, so update both stores.
  5. If a reviewer says the password fails, they may have changed it or deleted the account to test that. Run `open` again and update both stores.
- **A finished booking, without the reviewer paying.** You pay for a real one before the review, and get it back after. This needs live payments, so do it after step 5 of [the launch guide](README.md).
  1. Pick a cheap stay whose host knows about this. The reviewer will see its address and the host's phone, and the host will see the phone number you give.
  2. Open the reviewer's account (above), sign in to the app with it yourself, and give your own phone number when asked.
  3. Book one night **at least 30 days ahead**, and pay with your own card. A guest gets everything back only when cancelling 5 or more days before check-in, so this leaves time for a slow review.
  4. Check that the trip shows under Trips as confirmed, then sign out and send the app in.
  5. When the review ends, cancel the trip if the reviewer hasn't, **at least 5 days before check-in**. Do that before closing the account. Then check that the refund arrived. Ask Paystack whether it keeps its own fee on refunds.
  6. If the reviewer cancelled it, or deleted the account, and the store asks again, make a new booking.
- **Words for the stores' notes,** to paste under the sign-in details:

  > Homely books real places to stay, so payments are real. Please don't enter a card. This account already has a paid booking, under Trips: you can open it, see the address, and cancel it to see the refund. To see how booking works, choose any stay and dates and tap through to the payment page, then go back. Nothing is charged, and the dates are released after 15 minutes. To test deleting the account, cancel the booking under Trips first: an account with an upcoming booking can't be deleted.

- **Why Paystack and not in-app purchase:** the stay is a real place used outside the app. See Apple's guideline 3.1.3(e) and Google's payments policy.
- **Where to find things:** delete account is under Account. Report and block are in each chat, and "Report this stay" is on each stay.
