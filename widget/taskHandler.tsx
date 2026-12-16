// widget/taskHandler.tsx
// Appelé par Android hors de l'app : widget ajouté, mise à jour périodique (toutes les
// 30 min, le minimum d'Android, cf. app.json), redimensionné. On redessine depuis le dernier instantané.
import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import { renderSynapseWidget } from '../lib/widget';

export async function widgetTaskHandler({ widgetInfo, widgetAction, renderWidget }: WidgetTaskHandlerProps): Promise<void> {
  if (widgetAction === 'WIDGET_DELETED' || widgetAction === 'WIDGET_CLICK') return; // le tap ouvre l'app (OPEN_APP)
  renderWidget(await renderSynapseWidget(widgetInfo.widgetName, widgetInfo.width));
}
