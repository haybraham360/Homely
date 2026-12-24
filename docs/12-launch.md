# 12. Launch

**Real money must not move until every line in "Must be true" is ticked.** The owner ticks the business lines, not Claude Code.

## Must be true

**Stays**
- [ ] Only real stays are in production, each seen or video-checked by our team
- [ ] Each host has agreed in writing to be listed, to the price, and to the payout terms
- [ ] Each host has shown they own the place or may let it for short stays
- [ ] Every photo is of the actual place, used with permission
- [ ] `allow_sample_listings` is false, and searching production shows no sample stays

**Money**
- [ ] The business is registered, and Paystack has approved it for live payments
- [ ] An accountant has confirmed the tax rules, and `tax_rules` matches
- [ ] A lawyer has confirmed that we may collect guests' money and pay hosts later
- [ ] One real booking was paid, refunded and matched to the bank statement
- [ ] Someone is responsible for payouts and failed refunds every day

**Law and trust**
- [ ] Terms, privacy policy, cancellation rules and host agreement are reviewed by a lawyer and public
- [ ] Data protection advice taken (docs/10)
- [ ] State rules checked for every state we list in
- [ ] A support phone number or WhatsApp line is answered during check-in hours
- [ ] The name "Homely" is cleared for use, with domain and app names secured

**Technology**
- [ ] Phase 11 is done, and all five reviewers report nothing serious
- [ ] Production uses its own Supabase project, on a plan with backups, and a restore has been tried
- [ ] Alerts reach a person for payment mismatches, failed refunds, failed jobs and errors
- [ ] Turning `bookings_enabled` off has been tested

## Rules to look into

This is a list of things to ask about, not legal advice. Rules are changing.

- **Lagos consumption tax.** Industry guides describe a 5% state charge on short-stay accommodation. Ask who must collect it, the host or us. [Guide](https://nookpal.co/blog/shortlet-regulation-tax-lagos-nigeria)
- **Property manager registration.** The same guide says people managing lets for a fee are expected to register with LASRERA in Lagos.
- **Registration of short stays.** A January 2026 report says a Lagos tenancy bill would require it. Confirm whether it is now law. [Report](https://www.megastarmagazine.com/real-estate/lagos-state-tightens-noose-on-short-let-operators-amidst-mounting-housing-shortage/)
- **VAT** on our service fee, and equivalent rules in Abuja and other states.

## Loading real stays

1. Operators fill in a spreadsheet with one row per stay, plus a photo folder.
2. `npm run import:stays -- --file stays.csv --dry-run` lists every problem.
3. The import needs: an existing host account, address, contact phone, at least five photos with descriptions, price, power details, house rules, proof of permission, consent date and who checked it. Add a small private table for the last three.
4. It matches on `external_ref`, so running it again updates and never duplicates. `is_sample` is always false.
5. New stays arrive as drafts. An operator looks at each in the app, then publishes.

Start small: one city, 20 to 30 good stays, and hosts who answer quickly. A search app with few places feels broken, so list only the cities you really cover.

## Store review

- Both stores need a privacy form. Declare email, name, phone, messages, purchases and search text.
- Give reviewers a test account with a booking we have already paid for, and refund it after (docs/launch/store-listing.md). They pay nothing.
- Stays are used outside the app, so Paystack is allowed in place of in-app purchase. Check Apple's guideline 3.1.3(e) and Google's payments policy.
- If you offer Google sign-in on iPhone, read Apple's guideline 4.8 on login options.
- Account deletion, reporting and blocking must be easy to find.
- Don't mention Airbnb in the name, description, keywords or screenshots. The layout is familiar on purpose, so the name, icon, colours and store pictures must be clearly our own.

## Release order

1. Our team, with test payments.
2. 20 to 50 invited guests, real payments, one city.
3. Fix what they find. Add their failed searches to the evals.
4. Public release on Android, spread over several days, then iPhone.

If something goes wrong with money: turn off `bookings_enabled`, tell affected guests, then investigate.
