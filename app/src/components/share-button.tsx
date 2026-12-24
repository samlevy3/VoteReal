import { useState } from 'react';

import { shareLink } from '@/lib/share';

import { Button } from './ui';

/** Share a link; on browsers without a share sheet it copies the link and says so. */
export function ShareButton({ label, message, url, variant = 'ghost' }: { label: string; message: string; url: string; variant?: 'primary' | 'secondary' | 'ghost' }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      label={copied ? 'Link copied' : label}
      variant={variant}
      onPress={async () => {
        const r = await shareLink(message, url).catch(() => 'dismissed' as const);
        if (r === 'copied') {
          setCopied(true);
          setTimeout(() => setCopied(false), 2500);
        }
      }}
    />
  );
}
