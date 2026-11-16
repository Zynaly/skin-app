import { Redirect } from 'expo-router';

import { useApp } from '@/store/AppStore';

/** Entry route: send the user to the app or to sign-in. */
export default function Index() {
  const { user } = useApp();
  return <Redirect href={user ? '/home' : '/sign-in'} />;
}
