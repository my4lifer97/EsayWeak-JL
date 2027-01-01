// The live server. EXPO_PUBLIC_API_URL points a test run somewhere else.
export const API_URL = process.env.EXPO_PUBLIC_API_URL || 'https://api.esayweek.co.il'
// The app's free project at Expo, whose push service gives the phone an address. Not a secret. Passed by
// hand and not in app.json: there it would give the app a new storage inside Expo Go and sign everyone out.
export const EXPO_PROJECT_ID = '9cb8db8a-dcdb-4784-8fa3-53e5642ef57a'
