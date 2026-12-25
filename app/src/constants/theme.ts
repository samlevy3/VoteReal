/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://unistyl.es/), etc.
 */

import '@/global.css';

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#17181C',
    background: '#F2F3F4',
    backgroundElement: '#FFFFFF',
    backgroundSelected: '#E7E8EC',
    textSecondary: '#565A64',
    border: '#E2E3E7',
    /** Orange for text, links and outlines: dark enough to read. */
    accent: '#B23C08',
    /** The brand orange, for fills. Always with brandText on top. */
    brand: '#FF6A2B',
    brandText: '#17181C',
    yes: '#187A42',
    yesSoft: '#E3F4EA',
    no: '#B93A33',
    noSoft: '#FBE7E5',
    neutralSoft: '#EEEFF2',
  },
  dark: {
    text: '#F2F3F5',
    background: '#0E0F12',
    backgroundElement: '#1A1C21',
    backgroundSelected: '#2A2D34',
    textSecondary: '#A6ABB5',
    border: '#2A2D34',
    accent: '#FF9466',
    brand: '#FF6A2B',
    brandText: '#17181C',
    yes: '#4CC67F',
    yesSoft: '#16301F',
    no: '#FF7A70',
    noSoft: '#3A1A18',
    neutralSoft: '#22252B',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80, web: 96 }) ?? 0;
export const MaxContentWidth = 800;
