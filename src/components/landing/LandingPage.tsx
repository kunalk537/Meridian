import Link from "next/link";
import { Logo } from "@/components/shell/Logo";

const POINTS: [string, string][] = [
  ["It asks before it guesses", "Say what you're building. If the supply voltage, load or space would change the answer, the AI asks, then picks one to four parts and says what each one gives up."],
  ["Price the whole build", "Import the BOM KiCad exports. Get live cost at your build quantity, minimum orders, shortages, and a JLCPCB-ready file."],
  ["Every spec, every part", "Half a million in-stock parts with their full spec tables. Filter and sort on any of them."],
  ["Bring your own AI", "Paste a Claude or OpenAI API key to search here. It stays in your browser. Or connect Meridian to your own assistant over MCP, and use the plan you already have."],
];

export function LandingPage() {
  return (
    <div className="mx-auto max-w-[1080px] px-5 md:px-10">
      <header className="flex items-center justify-between py-6">
        <Logo />
        <nav className="flex gap-2">
          <a className="btn sm no-underline" href="https://github.com/kunalk537/Meridian">GitHub</a>
          <Link className="btn sm no-underline" href="/sign-in">Sign in</Link>
        </nav>
      </header>
      <section className="py-20 md:py-28">
        <h1 className="m-0 max-w-[17ch] text-[clamp(36px,6vw,62px)] font-bold leading-[1.04] tracking-[-0.03em]">Find the right part, with the reasons.</h1>
        <p className="mb-8 mt-6 max-w-[56ch] text-[17px] leading-relaxed text-ink2">Describe the job. AI asks what's missing, searches live distributor stock, and recommends parts you can take straight to your BOM.</p>
        <Link className="btn pri px-7 py-3.5 no-underline" href="/search">Search parts</Link>
      </section>
      <section className="grid gap-x-12 gap-y-9 border-t border-line py-14 md:grid-cols-2">
        {POINTS.map(([t, d]) => <div key={t}><h2 className="m-0 text-[17px] font-semibold">{t}</h2><p className="mb-0 mt-2 max-w-[48ch] text-[14px] leading-relaxed text-ink2">{d}</p></div>)}
      </section>
      <footer className="border-t border-line py-8 text-[12.5px] leading-relaxed text-ink3">LCSC works without a key. DigiKey, Mouser, Octopart and OEMsecrets work with your own.</footer>
    </div>
  );
}
