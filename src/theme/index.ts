export const colors = {
  navy: '#0B1B3A',
  navyDeep: '#071229',
  primary: '#2563EB',
  primaryDark: '#1D4ED8',
  primarySoft: '#EAF1FF',
  teal: '#0EA5A4',
  tealSoft: '#E6F7F6',
  violet: '#7C3AED',
  violetSoft: '#F1EAFE',

  bg: '#F5F7FB',
  surface: '#FFFFFF',
  border: '#E5E9F2',
  text: '#0F172A',
  textMuted: '#64748B',
  textFaint: '#94A3B8',

  success: '#16A34A',
  successSoft: '#E8F7EE',
  warning: '#D97706',
  warningSoft: '#FEF3E2',
  danger: '#DC2626',
  dangerSoft: '#FDECEC',
};

export const gradients = {
  brand: ['#1E3A8A', '#2563EB', '#0EA5A4'] as const,
  hero: ['#0B1B3A', '#132B5C', '#1D4ED8'] as const,
  ai: ['#4F46E5', '#7C3AED'] as const,
};

export const radius = { sm: 10, md: 14, lg: 20, xl: 28, pill: 999 };

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28 };

export const shadow = {
  card: {
    shadowColor: '#0F172A',
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  lifted: {
    shadowColor: '#1D4ED8',
    shadowOpacity: 0.25,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
  },
};

export const type = {
  h1: { fontSize: 28, fontWeight: '800' as const, color: colors.text, letterSpacing: -0.5 },
  h2: { fontSize: 22, fontWeight: '700' as const, color: colors.text, letterSpacing: -0.3 },
  h3: { fontSize: 17, fontWeight: '700' as const, color: colors.text },
  body: { fontSize: 15, color: colors.text, lineHeight: 22 },
  muted: { fontSize: 14, color: colors.textMuted, lineHeight: 20 },
  caption: { fontSize: 12, color: colors.textFaint },
  label: { fontSize: 13, fontWeight: '600' as const, color: colors.textMuted },
};
