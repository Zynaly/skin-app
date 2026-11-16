import AsyncStorage from '@react-native-async-storage/async-storage';

const key = (userId: string) => `skinclin:consent:llm:${userId}`;

/** Has this user agreed to send questions + a scan summary (never photos) to Google Gemini? */
export async function hasLlmConsent(userId: string) {
  return (await AsyncStorage.getItem(key(userId))) === '1';
}

export async function setLlmConsent(userId: string, granted: boolean) {
  if (granted) await AsyncStorage.setItem(key(userId), '1');
  else await AsyncStorage.removeItem(key(userId));
}
