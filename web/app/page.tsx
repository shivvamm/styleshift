import TryOnStudio from "@/components/TryOnStudio";

export default function Home() {
  return (
    <main className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">StyleShift</span>
          <span className="brand-tag">Try the look, not the person.</span>
        </div>
      </header>
      <TryOnStudio />
    </main>
  );
}
