# Welcome to your Expo app 👋

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

## Supabase setup

The app records one row per driving session in `public.driver_sessions`, including
the start and stop coordinates. Anonymous authentication keeps the app free of a
sign-in screen while row-level security limits each installation to its own rows.

1. In the Supabase Dashboard, enable anonymous sign-ins in the Auth settings.
2. Open the SQL Editor and run the contents of [`supabase/schema.sql`](./supabase/schema.sql).
   If you already ran an earlier version, run the updated script again to add
   the local-time offsets and readable view.
3. Copy `.env.example` to `.env.local` and set the project URL and publishable
   key. These `EXPO_PUBLIC_` values are included in the app bundle, so never put
   a `service_role` or secret key there.
4. Restart Expo with `npx expo start`.

The start and stop locations are recorded only when the corresponding button is
pressed; the app does not continuously track location. In Supabase Table Editor,
open `driver_sessions_readable` to see start/end times formatted in the device's
local time. The original `started_at` and `stopped_at` columns remain available
as timestamps for sorting and calculations. Existing records without a stored
offset are shown in UTC.

The History tab resolves trip coordinates to locality names on iOS and Android
and caches successful lookups on the device. If a place name cannot be resolved,
the coordinates remain visible as a fallback. Place-name lookup is not available
in the web version.

The My Vehicle tab lets each signed-in user add, view, update, and delete multiple
vehicle profiles. It stores vehicle details in `public.user_vehicles`; row-level
security limits each profile to its owner. Run the updated `supabase/schema.sql`
to create the table and policies or migrate an existing table to allow multiple
vehicles.

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **app-example** directory and create a blank **app** directory where you can start developing.

### Other setup steps

- To set up ESLint for linting, run `npx expo lint`, or follow our guide on ["Using ESLint and Prettier"](https://docs.expo.dev/guides/using-eslint/)
- If you'd like to set up unit testing, follow our guide on ["Unit Testing with Jest"](https://docs.expo.dev/develop/unit-testing/)
- Learn more about the TypeScript setup in this template in our guide on ["Using TypeScript"](https://docs.expo.dev/guides/typescript/)

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.
