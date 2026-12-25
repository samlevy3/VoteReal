import type { FontFamilyDefinition } from 'expo-font';

/** Public Sans: the free typeface made for the U.S. Web Design System (SIL Open Font License). */
export const APP_FONT = 'Public Sans';

/** One family with the weights the app uses, so styles only need fontWeight. */
export const APP_FONTS: FontFamilyDefinition[] = [
  {
    fontFamily: APP_FONT,
    fontDefinitions: [
      { weight: 400, path: require('@expo-google-fonts/public-sans/400Regular/PublicSans_400Regular.ttf') },
      { weight: 500, path: require('@expo-google-fonts/public-sans/500Medium/PublicSans_500Medium.ttf') },
      { weight: 600, path: require('@expo-google-fonts/public-sans/600SemiBold/PublicSans_600SemiBold.ttf') },
      { weight: 700, path: require('@expo-google-fonts/public-sans/700Bold/PublicSans_700Bold.ttf') },
    ],
  },
];
