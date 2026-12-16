// components/ChipScroller.tsx
// Rangée de pastilles qui défile à l'horizontale (catégories, collections, langues).
// Au doigt, c'est un ScrollView horizontal normal. Sur le web, une souris ne sait pas
// faire défiler une rangée horizontale : on ajoute le glisser-déposer et la molette
// verticale convertie en défilement horizontal. Un glisser n'active pas la pastille
// sous la souris au relâchement.
import { useEffect, useRef } from 'react';
import { Platform, ScrollView, ScrollViewProps } from 'react-native';

const DRAG_THRESHOLD = 4;

export default function ChipScroller({ children, ...props }: ScrollViewProps) {
  const ref = useRef<ScrollView>(null);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node: HTMLElement | null = (ref.current as any)?.getScrollableNode?.() ?? null;
    if (!node) return;

    let down = false;
    let dragged = false;
    let startX = 0;
    let startLeft = 0;

    const onDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      down = true;
      dragged = false;
      startX = e.clientX;
      startLeft = node.scrollLeft;
    };
    const onMove = (e: MouseEvent) => {
      if (!down) return;
      const dx = e.clientX - startX;
      if (!dragged && Math.abs(dx) > DRAG_THRESHOLD) {
        dragged = true;
        node.style.cursor = 'grabbing';
        node.style.userSelect = 'none';
      }
      if (dragged) node.scrollLeft = startLeft - dx;
    };
    const onUp = () => {
      if (!down) return;
      down = false;
      node.style.cursor = '';
      node.style.userSelect = '';
    };
    // Phase de capture : le clic qui termine un glisser n'atteint pas la pastille
    const onClick = (e: MouseEvent) => {
      if (!dragged) return;
      e.stopPropagation();
      e.preventDefault();
      dragged = false;
    };
    const onWheel = (e: WheelEvent) => {
      if (node.scrollWidth <= node.clientWidth) return;
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return; // trackpad horizontal : déjà géré
      node.scrollLeft += e.deltaY;
      e.preventDefault();
    };

    node.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    node.addEventListener('click', onClick, true);
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      node.removeEventListener('mousedown', onDown);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      node.removeEventListener('click', onClick, true);
      node.removeEventListener('wheel', onWheel);
    };
  }, []);

  return (
    <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} {...props}>
      {children}
    </ScrollView>
  );
}
