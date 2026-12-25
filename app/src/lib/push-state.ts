/**
 * on: this device gets alerts. off: it can, but isn't set up. denied: blocked in the device or browser settings.
 * needs-install: iPhone Safari, where only Home Screen apps can get alerts.
 * not-configured: the server side isn't set up yet. unsupported: this browser can't.
 */
export type PushState = 'on' | 'off' | 'denied' | 'needs-install' | 'not-configured' | 'unsupported';
