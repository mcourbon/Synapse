// components/ReviewForecastChart.tsx
// Profil : cartes déjà vues qui reviennent chacun des 7 prochains jours (aujourd'hui
// compris, retards inclus), en barres. Les nouvelles cartes n'y figurent pas : elles
// arrivent selon la limite du jour (voir selectDueCards).
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import type { DayForecast } from '../utils/engagement';

const BAR_MAX_HEIGHT = 80;

const staticStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginTop: 12,
    gap: 6,
  },
  column: {
    flex: 1,
    alignItems: 'center',
  },
  bar: {
    width: '70%',
    borderRadius: 6,
    minHeight: 3,
  },
  count: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 4,
    fontVariant: ['tabular-nums'],
  },
  day: {
    fontSize: 11,
    marginTop: 6,
    fontWeight: '600',
  },
});

function dayLabel(key: string, index: number): string {
  if (index === 0) return 'Auj.';
  if (index === 1) return 'Dem.';
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '');
}

export default function ReviewForecastChart({ forecast }: { forecast: DayForecast[] }) {
  const { theme } = useTheme();
  const max = Math.max(1, ...forecast.map(day => day.count));
  const total = forecast.reduce((sum, day) => sum + day.count, 0);

  return (
    <View>
      <View style={staticStyles.row}>
        {forecast.map((day, index) => (
          <View key={day.key} style={staticStyles.column}>
            <Text style={[staticStyles.count, { color: day.count > 0 ? theme.text : theme.textSecondary }]}>
              {day.count}
            </Text>
            <View
              style={[
                staticStyles.bar,
                {
                  height: Math.round((day.count / max) * BAR_MAX_HEIGHT),
                  backgroundColor: day.count > 0 ? theme.primary : theme.border,
                  opacity: index === 0 ? 1 : 0.75,
                },
              ]}
            />
            <Text style={[staticStyles.day, { color: index === 0 ? theme.primary : theme.textSecondary }]}>
              {dayLabel(day.key, index)}
            </Text>
          </View>
        ))}
      </View>
      <Text style={{ fontSize: 12, color: theme.textSecondary, marginTop: 10 }}>
        {total === 0
          ? 'Aucune révision prévue cette semaine, hors nouvelles cartes.'
          : `${total} révision${total > 1 ? 's' : ''} prévue${total > 1 ? 's' : ''} sur 7 jours, hors nouvelles cartes.`}
      </Text>
    </View>
  );
}
