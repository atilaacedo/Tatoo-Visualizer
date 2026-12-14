import { Canvas3D } from './components/Canvas3D';
import { Sidebar } from './components/Sidebar';

export function App() {
  return (
    <main className="flex h-screen w-screen overflow-hidden bg-zinc-950">
      <Sidebar />
      <Canvas3D />
    </main>
  );
}

export default App;
