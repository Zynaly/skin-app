import { useEffect, useState } from 'react';
import { Keyboard, LayoutAnimation, Platform } from 'react-native';

/**
 * Whether the soft keyboard is open, and its height. Screens use it to reshape themselves
 * (collapse headings, hide extras) so form fields keep enough room, with a short animation.
 */
export function useKeyboard() {
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const change = (h: number) => {
      LayoutAnimation.configureNext(LayoutAnimation.create(180, 'easeInEaseOut', 'opacity'));
      setHeight(h);
    };
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => change(e.endCoordinates.height));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => change(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  return { visible: height > 0, height };
}
