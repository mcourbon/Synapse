// components/ActivityHistoryChart.tsx
// Profil : réponses par semaine sur les 12 dernières semaines (weeklyActivity), en
// barres, la semaine en cours en dernier et en plein. Sert à voir sa régularité dans
// le temps, là où le reste du profil ne montre que des totaux.
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import type { WeekActivity } from '../utils/engagement';

const BAR_MAX_HEIGHT = 70;

const staticStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    marginTop: 12,
    gap: 4,
    height: BAR_MAX_HEIGHT,
  },
  column: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  bar: {
    width: '80%',
    borderRadius: 4,
    minHeight: 3,
  },
  labels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  label: {
    fontSize: 11,
    fontWeight: '600',
  },
});

function weekLabel(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }).replace('.', '');
}

export default function ActivityHistoryChart({ weeks }: { weeks: WeekActivity[] }) {
  const { theme } = useTheme();
  if (weeks.length === 0) return null;
  const max = Math.max(1, ...weeks.map(week => week.count));
  const total = weeks.reduce((sum, week) => sum + week.count, 0);
  const activeWeeks = weeks.filter(week => week.count > 0).length;
  const last = weeks.length - 1;

  return (
    <View>
      <View style={staticStyles.row}>
        {weeks.map((week, index) => (
          <View key={week.key} style={staticStyles.column}>
            <View
              style={[
                staticStyles.bar,
                {
                  height: Math.round((week.count / max) * BAR_MAX_HEIGHT),
                  backgroundColor: week.count > 0 ? theme.primary : theme.border,
                  opacity: index === last ? 1 : 0.6,
                },
              ]}
            />
          </View>
        ))}
      </View>
      <View style={staticStyles.labels}>
        <Text style={[staticStyles.label, { color: theme.textSecondary }]}>{weekLabel(weeks[0].key)}</Text>
        <Text style={[staticStyles.label, { color: theme.primary }]}>Cette semaine</Text>
      </View>
      <Text style={{ fontSize: 12, color: theme.textSecondary, marginTop: 10 }}>
        {total === 0
          ? 'Pas encore de révisions sur les 12 dernières semaines.'
          : `${total} réponse${total > 1 ? 's' : ''} en 12 semaines, ${activeWeeks} semaine${activeWeeks > 1 ? 's' : ''} active${activeWeeks > 1 ? 's' : ''}. Cette semaine : ${weeks[last].count}.`}
      </Text>
    </View>
  );
}
