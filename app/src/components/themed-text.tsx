import { Platform, StyleSheet, Text, type TextProps } from 'react-native';

import { APP_FONT, HEADLINE_FONT } from '@/constants/fonts';
import { Fonts, ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type ThemedTextProps = TextProps & {
  type?: 'default' | 'title' | 'heading' | 'small' | 'smallBold' | 'subtitle' | 'link' | 'linkPrimary' | 'code';
  themeColor?: ThemeColor;
};

export function ThemedText({ style, type = 'default', themeColor, ...rest }: ThemedTextProps) {
  const theme = useTheme();

  const color = theme[themeColor ?? (type === 'linkPrimary' ? 'accent' : 'text')];
  return <Text style={[{ color, fontFamily: APP_FONT }, styles[type], style]} {...rest} />;
}

const styles = StyleSheet.create({
  small: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: 500,
  },
  smallBold: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: 700,
  },
  default: {
    fontSize: 16,
    lineHeight: 24,
    fontWeight: 500,
  },
  title: {
    fontFamily: HEADLINE_FONT,
    fontSize: 46,
    fontWeight: 900,
    lineHeight: 46,
    letterSpacing: -1.2,
  },
  subtitle: {
    fontFamily: HEADLINE_FONT,
    fontSize: 27,
    lineHeight: 32,
    fontWeight: 900,
    letterSpacing: -0.4,
  },
  heading: {
    fontFamily: HEADLINE_FONT,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: 900,
    letterSpacing: -0.2,
  },
  link: {
    lineHeight: 30,
    fontSize: 14,
  },
  linkPrimary: {
    lineHeight: 20,
    fontSize: 14,
  },
  code: {
    fontFamily: Fonts.mono,
    fontWeight: Platform.select({ android: 700 }) ?? 500,
    fontSize: 12,
  },
});
