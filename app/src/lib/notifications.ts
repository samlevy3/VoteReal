// Native apps. The website and Home Screen app use notifications.web.ts. Keep the exports the same.
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import type { PushState } from './push-state';
import { supabase } from './supabase';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: false,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

const projectId = () => Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;

export async function getPushState(): Promise<PushState> {
  if (!Device.isDevice) return 'unsupported';
  if (!projectId()) return 'not-configured';
  const { status, canAskAgain } = await Notifications.getPermissionsAsync();
  return status === 'granted' ? 'on' : canAskAgain ? 'off' : 'denied';
}

/** Ask for permission, get an Expo push token, and save it for the signed-in user. */
export async function registerForPush(_userId: string, { prompt = true } = {}): Promise<PushState> {
  if (!Device.isDevice) return 'unsupported';

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', { name: 'Bills', importance: 3 /* DEFAULT */ });
  }

  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted' && prompt) status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return 'denied';

  const id = projectId();
  if (!id) {
    console.warn('No EAS projectId; run `npx eas-cli init` to enable push notifications.');
    return 'not-configured';
  }

  const token = (await Notifications.getExpoPushTokenAsync({ projectId: id })).data;
  const { error } = await supabase.rpc('register_push_device', { p_token: token, p_platform: Platform.OS });
  if (error) throw new Error(error.message);
  return 'on';
}

/** Stop alerts to this device for the signed-in user (used when signing out). */
export async function unregisterPush(): Promise<void> {
  const id = projectId();
  if (!Device.isDevice || !id || (await Notifications.getPermissionsAsync()).status !== 'granted') return;
  const token = (await Notifications.getExpoPushTokenAsync({ projectId: id })).data;
  await supabase.from('push_tokens').delete().eq('token', token);
}

function route(data: Record<string, unknown> | undefined) {
  if (!data) return;
  if (typeof data.billId === 'string') router.push({ pathname: '/bill/[id]', params: { id: data.billId } });
  else if (data.screen === 'history') router.navigate('/history');
  else if (data.screen === 'vote') router.navigate(typeof data.city === 'string' ? { pathname: '/', params: { city: data.city } } : '/');
}

/** Open the right screen when the user taps a notification (including on cold start). */
export function useNotificationRouting(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const last = Notifications.getLastNotificationResponse();
    if (last) route(last.notification.request.content.data);
    const sub = Notifications.addNotificationResponseReceivedListener((r) => route(r.notification.request.content.data));
    return () => sub.remove();
  }, [enabled]);
}
