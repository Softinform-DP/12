# Google Play Data Safety Form — GrainCheck

This document maps to the Google Play Console "Data safety" section.
Use it as a reference when filling out the form.

## Does your app collect or share any of the required user data types?

**No.** (Purchase data is handled entirely by Google Play, not by the app.)

## Data collection and sharing

| Question | Answer |
|----------|--------|
| Does your app collect any user data? | No |
| Does your app share any user data with third parties? | No |
| Does your app use third-party libraries or SDKs that collect data? | No |

## Data types NOT collected

- Location: No
- Personal info (name, email, etc.): No
- Financial info: No (payments handled by Google Play / Apple)
- Health info: No
- Messages: No
- Photos/videos: No
- Audio: No
- Files and docs: No
- Calendar: No
- Contacts: No
- App activity: No (no analytics)
- Web browsing: No
- App info and performance: No (no crash reporting)
- Device or other IDs: No

## Data handling

| Question | Answer |
|----------|--------|
| Is data encrypted in transit? | N/A (no data transmitted) |
| Can users request data deletion? | N/A (all data is local, user controls it) |
| Is data processing by a third party? | No |

## In-App Purchases

The app uses Google Play Billing (Android) and Apple StoreKit (iOS) for subscription management. All payment processing is handled by the platform. The app only stores the subscription status locally (tier, expiry date).

## Security

All data is stored locally on the device using platform-native key-value storage
(Capacitor Preferences on mobile, localStorage on web). No data is ever
transmitted to any server.

## Privacy Policy URL

`https://graincheck.app/privacy`
