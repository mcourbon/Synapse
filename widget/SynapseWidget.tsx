// widget/SynapseWidget.tsx
// Widget d'écran d'accueil Android (react-native-android-widget) : cartes à réviser,
// objectif du jour et série. Un tap ouvre l'app. Même esprit que l'app : peu d'infos,
// lisibles d'un coup d'œil. Rendu par la librairie en vues natives (pas de vrai React Native).
import React from 'react';
import { FlexWidget, TextWidget } from 'react-native-android-widget';
import type { WidgetState } from '../utils/widgetState';

const COLORS = {
  light: { bg: '#ffffff', text: '#333333', muted: '#8E8E93', primary: '#007AFF', done: '#10B981', flame: '#FF9500' },
  dark: { bg: '#2d2d30', text: '#ffffff', muted: '#98989D', primary: '#0A84FF', done: '#30D158', flame: '#FF9F0A' },
} as const;

export function SynapseWidget({ state, dark }: { state: WidgetState | null; dark: boolean }) {
  const c = dark ? COLORS.dark : COLORS.light;

  // Pas encore de données : l'app n'a jamais été ouverte depuis l'ajout du widget
  if (!state) {
    return (
      <FlexWidget
        clickAction="OPEN_APP"
        style={{ height: 'match_parent', width: 'match_parent', backgroundColor: c.bg, borderRadius: 22, padding: 14, justifyContent: 'center', alignItems: 'center' }}
      >
        <TextWidget text="Synapse" style={{ fontSize: 16, fontWeight: '700', color: c.primary }} />
        <TextWidget text="Ouvre l'app pour afficher tes cartes" style={{ fontSize: 12, color: c.muted, textAlign: 'center', marginTop: 6 }} />
      </FlexWidget>
    );
  }

  const allDone = state.due === 0;
  const goalText = state.done
    ? 'Objectif atteint ✓'
    : state.allDueGoal
      ? `Aujourd'hui : ${state.todayCount} / ${state.goal}`
      : `Objectif : ${state.todayCount} / ${state.goal}`;

  return (
    <FlexWidget
      clickAction="OPEN_APP"
      style={{ height: 'match_parent', width: 'match_parent', backgroundColor: c.bg, borderRadius: 22, padding: 14, justifyContent: 'space-between' }}
    >
      <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <TextWidget text="Synapse" style={{ fontSize: 14, fontWeight: '700', color: c.primary }} />
        {state.streak > 0 ? (
          <TextWidget text={`🔥 ${state.streak}`} style={{ fontSize: 14, fontWeight: '700', color: c.flame }} />
        ) : (
          <TextWidget text=" " style={{ fontSize: 14 }} />
        )}
      </FlexWidget>

      <FlexWidget style={{ width: 'match_parent' }}>
        <TextWidget
          text={allDone ? '✓' : String(state.due)}
          style={{ fontSize: 38, fontWeight: '800', color: allDone ? c.done : c.text }}
        />
        <TextWidget
          text={allDone ? 'Tout est révisé' : state.due > 1 ? 'cartes à réviser' : 'carte à réviser'}
          style={{ fontSize: 13, fontWeight: '600', color: c.muted }}
        />
      </FlexWidget>

      <TextWidget
        text={goalText}
        style={{ fontSize: 12, fontWeight: '700', color: state.done ? c.done : c.primary }}
        maxLines={1}
      />
    </FlexWidget>
  );
}
