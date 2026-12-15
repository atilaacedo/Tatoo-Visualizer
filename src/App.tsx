import { useEffect, useRef, useState } from 'react';
import { Canvas3D, type CanvasCaptureBridge } from './components/Canvas3D';
import { Sidebar } from './components/Sidebar';
import { useTattooStore } from './store/useTattooStore';
import {
  loadSessionFromIndexedDb,
  saveSessionToIndexedDb,
} from './utils/studioExports';

export function App() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const captureBridgeRef = useRef<CanvasCaptureBridge | null>(null);
  const hydratedRef = useRef(false);

  const tattoos = useTattooStore((s) => s.tattoos);
  const skinTone = useTattooStore((s) => s.skinTone);
  const biotype = useTattooStore((s) => s.biotype);
  const clientName = useTattooStore((s) => s.clientName);
  const sessionNotes = useTattooStore((s) => s.sessionNotes);
  const exportProjectData = useTattooStore((s) => s.exportProjectData);
  const loadProjectData = useTattooStore((s) => s.loadProjectData);

  // Restore last auto-saved session from IndexedDB on mount
  useEffect(() => {
    let active = true;
    void loadSessionFromIndexedDb()
      .then((saved) => {
        if (!active) return;
        if (saved && (saved.tattoos.length > 0 || saved.clientName || saved.sessionNotes)) {
          loadProjectData(saved);
        }
      })
      .finally(() => {
        hydratedRef.current = true;
      });
    return () => {
      active = false;
    };
  }, [loadProjectData]);

  // Debounced auto-save to IndexedDB whenever project state changes
  useEffect(() => {
    if (!hydratedRef.current) return;
    const timer = window.setTimeout(() => {
      void saveSessionToIndexedDb(exportProjectData());
    }, 800);
    return () => window.clearTimeout(timer);
  }, [tattoos, skinTone, biotype, clientName, sessionNotes, exportProjectData]);

  return (
    <main className="flex h-screen w-screen overflow-hidden bg-zinc-950">
      {sidebarOpen && <Sidebar captureBridgeRef={captureBridgeRef} />}
      <Canvas3D
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        captureBridgeRef={captureBridgeRef}
      />
    </main>
  );
}

export default App;
