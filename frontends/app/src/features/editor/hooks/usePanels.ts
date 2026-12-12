import { useState } from 'preact/hooks';

/** Collapsible panels (web deviation — frees vertical space for the editor). */
export function usePanels() {
  const [carouselCollapsed, setCarouselCollapsed] = useState(false);
  const [timelineCollapsed, setTimelineCollapsed] = useState(false);
  return { carouselCollapsed, setCarouselCollapsed, timelineCollapsed, setTimelineCollapsed };
}
