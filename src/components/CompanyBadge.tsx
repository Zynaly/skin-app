import { Image, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/theme';

const logo = require('../../assets/rizviz-logo.png');
const ASPECT = 188 / 611;

/** Rizviz International Impex logo. It has a white background, so place it on light surfaces. */
export function CompanyLogo({ width = 150 }: { width?: number }) {
  return <Image source={logo} style={{ width, height: width * ASPECT }} resizeMode="contain" />;
}

const mark = require('../../assets/rizviz-mark.png');

/** Square "R" emblem from the logo, for avatars and small badges. */
export function CompanyMark({ size = 32 }: { size?: number }) {
  return <Image source={mark} style={{ width: size, height: size }} resizeMode="contain" />;
}

/** "A product of" credit with the company logo. */
export function CompanyBadge({ width = 150 }: { width?: number }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>A product of</Text>
      <CompanyLogo width={width} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: 'center', gap: 6 },
  label: { fontSize: 11, fontWeight: '600', color: colors.textFaint, letterSpacing: 0.6, textTransform: 'uppercase' },
});
