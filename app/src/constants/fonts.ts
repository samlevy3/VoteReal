import type { FontFamilyDefinition } from 'expo-font';

/** Public Sans: the free typeface made for the U.S. Web Design System (SIL Open Font License). */
const FAMILY = 'Public Sans';
/** For styles. The web gets fallbacks, for symbols Public Sans lacks and in case it can't load. */
export const APP_FONT = process.env.EXPO_OS === 'web' ? `${FAMILY}, system-ui, sans-serif` : FAMILY;

/** Headlines: Archivo, expanded and black (SIL Open Font License, see assets/fonts). */
const HEADLINE = 'Archivo Expanded Black';
export const HEADLINE_FONT = process.env.EXPO_OS === 'web' ? `${HEADLINE}, ${APP_FONT}` : HEADLINE;

/** One family with the weights the app uses, so styles only need fontWeight. */
export const APP_FONTS: FontFamilyDefinition[] = [
  {
    fontFamily: FAMILY,
    fontDefinitions: [
      { weight: 400, path: require('@expo-google-fonts/public-sans/400Regular/PublicSans_400Regular.ttf') },
      { weight: 500, path: require('@expo-google-fonts/public-sans/500Medium/PublicSans_500Medium.ttf') },
      { weight: 600, path: require('@expo-google-fonts/public-sans/600SemiBold/PublicSans_600SemiBold.ttf') },
      { weight: 700, path: require('@expo-google-fonts/public-sans/700Bold/PublicSans_700Bold.ttf') },
    ],
  },
  { fontFamily: HEADLINE, fontDefinitions: [{ weight: 900, path: require('../../assets/fonts/ArchivoExpandedBlack.ttf') }] },
];
