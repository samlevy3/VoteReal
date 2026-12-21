import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { supabase } from './supabase';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: false,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

export type PushStatus = 'registered' | 'denied' | 'unsupported' | 'not-configured';

/** Ask for permission, get an Expo push token, and save it for the signed-in user. */
export async function registerForPush(userId: string, { prompt = true } = {}): Promise<PushStatus> {
  if (Platform.OS === 'web' || !Device.isDevice) return 'unsupported';

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', { name: 'Bills', importance: 3 /* DEFAULT */ });
  }

  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted' && prompt) status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return 'denied';

  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) {
    console.warn('No EAS projectId; run `npx eas-cli init` to enable push notifications.');
    return 'not-configured';
  }

  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  const { error } = await supabase
    .from('push_tokens')
    .upsert({ token, user_id: userId, platform: Platform.OS, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
  return 'registered';
}

function route(data: Record<string, unknown> | undefined) {
  if (!data) return;
  if (typeof data.billId === 'string') router.push({ pathname: '/bill/[id]', params: { id: data.billId } });
  else if (data.screen === 'history') router.navigate('/history');
  else if (data.screen === 'vote') router.navigate('/');
}

/** Open the right screen when the user taps a notification (including on cold start). */
export function useNotificationRouting(enabled: boolean) {
  useEffect(() => {
    if (!enabled || Platform.OS === 'web') return;
    const last = Notifications.getLastNotificationResponse();
    if (last) route(last.notification.request.content.data);
    const sub = Notifications.addNotificationResponseReceivedListener((r) => route(r.notification.request.content.data));
    return () => sub.remove();
  }, [enabled]);
}
