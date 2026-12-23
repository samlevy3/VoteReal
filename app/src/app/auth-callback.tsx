import { Redirect } from 'expo-router';

/** Native OAuth returns to votereal://auth-callback; the auth session handles the code, so just move on. */
export default function AuthCallback() {
  return <Redirect href="/settings" />;
}
