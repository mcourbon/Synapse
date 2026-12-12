// widget/SynapseWidget.tsx
// Widgets d'écran d'accueil Android (react-native-android-widget), à choisir dans la
// liste des widgets du téléphone. Même esprit que l'app : peu d'infos, lisibles d'un
// coup d'œil ; un tap ouvre l'app. Rendus par la librairie en vues natives.
//  - Synapse : cartes à réviser, objectif, série (2×2)
//  - SynapseMini : la même chose sur une ligne (bande 3×1)
//  - SynapseGoal : l'objectif du jour en grand, avec une barre de progression (2×2)
//  - SynapseQuestion : une question à se remémorer, qui change chaque heure (4×2)
import React from 'react';
import { FlexWidget, SvgWidget, TextWidget } from 'react-native-android-widget';
import { checkCircleSvg, flameSvg } from './icons';
import type { WidgetState } from '../utils/widgetState';

type Palette = { bg: `#${string}`; text: `#${string}`; muted: `#${string}`; primary: `#${string}`; done: `#${string}`; flame: `#${string}`; track: `#${string}` };

const LIGHT: Palette = { bg: '#ffffff', text: '#333333', muted: '#8E8E93', primary: '#007AFF', done: '#10B981', flame: '#FF9500', track: '#E5E5EA' };
const DARK: Palette = { bg: '#2d2d30', text: '#ffffff', muted: '#98989D', primary: '#0A84FF', done: '#30D158', flame: '#FF9F0A', track: '#48484A' };

export const palette = (dark: boolean) => (dark ? DARK : LIGHT);

const RADIUS = 22;
const fill = { height: 'match_parent', width: 'match_parent' } as const;

function plural(n: number, word: string) {
  return `${n} ${word}${n > 1 ? 's' : ''}`;
}

function goalLine(state: WidgetState) {
  if (state.done) return 'Objectif atteint';
  return `${state.allDueGoal ? "Aujourd'hui" : 'Objectif'} : ${state.todayCount} / ${state.goal}`;
}

/** Le check de l'app (checkmark-circle), à la place du caractère ✓. */
function Check({ c, size }: { c: Palette; size: number }) {
  return <SvgWidget svg={checkCircleSvg(c.done)} style={{ width: size, height: size }} />;
}

/** Ligne d'objectif ; atteint : check + texte vert. */
function GoalLine({ state, c, size = 12 }: { state: WidgetState; c: Palette; size?: number }) {
  if (!state.done) {
    return <TextWidget text={goalLine(state)} style={{ fontSize: size, fontWeight: '700', color: c.primary }} maxLines={1} />;
  }
  return (
    <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Check c={c} size={size + 3} />
      <TextWidget text={` ${goalLine(state)}`} style={{ fontSize: size, fontWeight: '700', color: c.done }} maxLines={1} />
    </FlexWidget>
  );
}

/** Aucune donnée : l'app n'a pas encore été ouverte depuis l'ajout du widget. */
export function EmptyWidget({ c }: { c: Palette }) {
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...fill, backgroundColor: c.bg, borderRadius: RADIUS, padding: 12, justifyContent: 'center', alignItems: 'center' }}>
      <TextWidget text="Synapse" style={{ fontSize: 15, fontWeight: '700', color: c.primary }} />
      <TextWidget text="Ouvre l'app pour afficher tes cartes" style={{ fontSize: 12, color: c.muted, textAlign: 'center', marginTop: 4 }} maxLines={2} />
    </FlexWidget>
  );
}

/** Série : la flamme de l'app (Ionicons flame) + le nombre, comme le badge de l'accueil. */
function Streak({ state, c, size = 14 }: { state: WidgetState; c: Palette; size?: number }) {
  if (state.streak <= 0) return <TextWidget text=" " style={{ fontSize: size }} />;
  return (
    <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
      <SvgWidget svg={flameSvg(c.flame)} style={{ width: size + 4, height: size + 4 }} />
      <TextWidget text={` ${state.streak}`} style={{ fontSize: size, fontWeight: '700', color: c.text }} />
    </FlexWidget>
  );
}

// ---- 1. Classique ----
export function SynapseWidget({ state, c }: { state: WidgetState; c: Palette }) {
  const allDone = state.due === 0;
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...fill, backgroundColor: c.bg, borderRadius: RADIUS, padding: 14, justifyContent: 'space-between' }}>
      <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <TextWidget text="Synapse" style={{ fontSize: 14, fontWeight: '700', color: c.primary }} />
        <Streak state={state} c={c} />
      </FlexWidget>
      <FlexWidget style={{ width: 'match_parent' }}>
        {allDone
          ? <Check c={c} size={40} />
          : <TextWidget text={String(state.due)} style={{ fontSize: 38, fontWeight: '800', color: c.text }} />}
        <TextWidget text={allDone ? 'Tout est révisé' : state.due > 1 ? 'cartes à réviser' : 'carte à réviser'} style={{ fontSize: 13, fontWeight: '600', color: c.muted, marginTop: allDone ? 4 : 0 }} />
      </FlexWidget>
      <GoalLine state={state} c={c} />
    </FlexWidget>
  );
}

// ---- 2. Mini (une ligne) ----
export function SynapseMiniWidget({ state, c }: { state: WidgetState; c: Palette }) {
  const allDone = state.due === 0;
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...fill, backgroundColor: c.bg, borderRadius: RADIUS, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
        {allDone
          ? <Check c={c} size={22} />
          : <TextWidget text={String(state.due)} style={{ fontSize: 24, fontWeight: '800', color: c.text }} />}
        <TextWidget text={allDone ? '  Tout est révisé' : '  à réviser'} style={{ fontSize: 13, fontWeight: '600', color: c.muted }} />
      </FlexWidget>
      <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
        {state.done
          ? <Check c={c} size={16} />
          : <TextWidget text={`${state.todayCount}/${state.goal}`} style={{ fontSize: 13, fontWeight: '700', color: c.primary }} />}
        {state.streak > 0 && <TextWidget text="   " style={{ fontSize: 13 }} />}
        {state.streak > 0 && <Streak state={state} c={c} size={13} />}
      </FlexWidget>
    </FlexWidget>
  );
}

// ---- 3. Objectif (barre de progression) ----
export function SynapseGoalWidget({ state, c, width }: { state: WidgetState; c: Palette; width: number }) {
  const padding = 14;
  const barWidth = Math.max(40, Math.round(width - padding * 2));
  const ratio = state.done ? 1 : state.goal > 0 ? Math.min(1, state.todayCount / state.goal) : 0;
  const filled = Math.round(barWidth * ratio);
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...fill, backgroundColor: c.bg, borderRadius: RADIUS, padding, justifyContent: 'space-between' }}>
      <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <TextWidget text="Objectif du jour" style={{ fontSize: 13, fontWeight: '700', color: c.muted }} />
        <Streak state={state} c={c} size={13} />
      </FlexWidget>
      <FlexWidget style={{ width: 'match_parent' }}>
        {state.done ? (
          <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Check c={c} size={30} />
            <TextWidget text=" Atteint" style={{ fontSize: 26, fontWeight: '800', color: c.done }} />
          </FlexWidget>
        ) : (
          <TextWidget text={`${state.todayCount} / ${state.goal}`} style={{ fontSize: 30, fontWeight: '800', color: c.text }} />
        )}
        <FlexWidget style={{ width: barWidth, height: 8, borderRadius: 4, backgroundColor: c.track, marginTop: 8, flexDirection: 'row' }}>
          {filled > 0 && <FlexWidget style={{ width: filled, height: 8, borderRadius: 4, backgroundColor: state.done ? c.done : c.primary }} />}
        </FlexWidget>
      </FlexWidget>
      <TextWidget
        text={state.due === 0 ? 'Tout est révisé' : `${plural(state.due, 'carte')} à réviser`}
        style={{ fontSize: 12, fontWeight: '600', color: c.muted }}
        maxLines={1}
      />
    </FlexWidget>
  );
}

// ---- 4. Question à se remémorer ----
export function SynapseQuestionWidget({ state, c }: { state: WidgetState; c: Palette }) {
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...fill, backgroundColor: c.bg, borderRadius: RADIUS, padding: 16, justifyContent: 'space-between' }}>
      <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <TextWidget text={state.question ? 'Tu te souviens ?' : 'Synapse'} style={{ fontSize: 13, fontWeight: '700', color: c.primary }} />
        <Streak state={state} c={c} size={13} />
      </FlexWidget>
      {state.question ? (
        <TextWidget text={state.question} style={{ fontSize: 18, fontWeight: '700', color: c.text }} maxLines={3} truncate="END" />
      ) : (
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Check c={c} size={22} />
          <TextWidget text="  Tout est révisé pour aujourd'hui" style={{ fontSize: 16, fontWeight: '700', color: c.done }} maxLines={2} />
        </FlexWidget>
      )}
      <TextWidget
        text={state.due > 0 ? `${plural(state.due, 'carte')} à réviser · touche pour la réponse` : goalLine(state)}
        style={{ fontSize: 12, fontWeight: '600', color: c.muted }}
        maxLines={1}
      />
    </FlexWidget>
  );
}
