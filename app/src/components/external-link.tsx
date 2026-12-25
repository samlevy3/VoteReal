import { Href, Link } from 'expo-router';
import { openBrowserAsync, WebBrowserPresentationStyle } from 'expo-web-browser';
import { type ComponentProps } from 'react';

type Props = Omit<ComponentProps<typeof Link>, 'href'> & { href: Href & string };

/** 44px tall, so it's easy to tap. On the web a link is inline unless told otherwise. */
const target = { paddingVertical: 12, ...(process.env.EXPO_OS === 'web' ? { display: 'flex' as const } : {}) };

export function ExternalLink({ href, style, ...rest }: Props) {
  return (
    <Link
      target="_blank"
      {...rest}
      style={[target, style]}
      href={href}
      onPress={async (event) => {
        if (process.env.EXPO_OS !== 'web') {
          // Prevent the default behavior of linking to the default browser on native.
          event.preventDefault();
          // Open the link in an in-app browser.
          await openBrowserAsync(href, {
            presentationStyle: WebBrowserPresentationStyle.AUTOMATIC,
          });
        }
      }}
    />
  );
}
