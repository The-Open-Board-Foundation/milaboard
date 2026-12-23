import {
  CheckSquare, PenLine, Folder,
  Gamepad2, BookOpen, Palette, Search, Lightbulb, CalendarDays,
  Server, Lock, Heart, createLucideIcon, Image as ImageIcon
} from 'lucide-react';
import { ICON_SIZE } from '../lib/uiScale';

/*! GitHub icon from lucide-react 0.511.0
ISC License

Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2022.

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
*/
const Github = createLucideIcon('github', [
  [
    'path',
    {
      d: 'M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4',
      key: 'tonef'
    }
  ],
  ['path', { d: 'M9 18c-4.51 2-5-2-7-2', key: '9comsn' }]
]);

const Logo = ({ size = 36 }: any) => (
  <div
    className="rounded-full bg-ink flex items-center justify-center shrink-0"
    style={{ width: size, height: size }}
  >
    <svg viewBox="0 0 24 24" className="w-[45%] h-[45%] text-white fill-current">
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" opacity="0.5" />
    </svg>
  </div>
);

const serif = { fontFamily: 'Georgia, "Times New Roman", serif' };

const MockTextLines = ({ lines = 3, className = '' }: any) => (
  <div className={`space-y-1.5 ${className}`}>
    {Array.from({ length: lines }).map((_, i) => (
      <div
        key={i}
        className="h-2 rounded-full bg-n-200"
        style={{ width: i === lines - 1 ? '55%' : `${85 - i * 8}%` }}
      />
    ))}
  </div>
);

const MockNote = ({ className = '', color = 'var(--mila-white)', lines = 3 }: any) => (
  <div
    className={`bg-white rounded-ui-sm border border-n-200 shadow-sm p-3 ${className}`}
    style={{ backgroundColor: color }}
  >
    <MockTextLines lines={lines} />
  </div>
);

const MockColumn = ({ className = '', title = 'To do', items = 2 }: any) => (
  <div className={`bg-white/90 rounded-ui-sm border border-n-200 shadow-sm p-2.5 w-40 ${className}`}>
    <div className="text-ui-xs font-semibold text-c-700 mb-2 px-0.5">{title}</div>
    <div className="space-y-1.5">
      {Array.from({ length: items }).map((_, i) => (
        <div key={i} className="bg-n-50 rounded-ui-sm border border-n-150 p-1.5">
          <MockTextLines lines={i === 0 ? 2 : 1} />
        </div>
      ))}
    </div>
  </div>
);

const MockChecklist = ({ className = '' }: any) => (
  <div className={`bg-white rounded-ui-sm border border-n-200 shadow-sm p-3 ${className}`}>
    <div className="space-y-2">
      {[true, true, false, false].map((checked, i) => (
        <div key={i} className="flex items-center gap-2">
          <div
            className={`w-3.5 h-3.5 rounded-ui-sm border flex items-center justify-center shrink-0 ${
              checked ? 'bg-accent border-accent' : 'border-c-300'
            }`}
          >
            {checked && <CheckSquare size={9} className="text-white" strokeWidth={3} />}
          </div>
          <div className={`h-1.5 rounded-full bg-n-200 ${checked ? 'w-16 opacity-50' : 'w-20'}`} />
        </div>
      ))}
    </div>
  </div>
);

const MockImageCard = ({ className = '' }: any) => (
  <div className={`rounded-ui-sm border border-n-200 shadow-sm overflow-hidden bg-white ${className}`}>
    <div
      className="h-16 flex items-center justify-center"
      style={{ background: 'linear-gradient(135deg, var(--mila-c-300) 0%, var(--mila-c-400) 100%)' }}
    >
      <ImageIcon size={ICON_SIZE.xl} className="text-white/80" />
    </div>
    <div className="p-2">
      <MockTextLines lines={1} />
    </div>
  </div>
);

const MockBoardTile = ({ className = '', color = 'var(--mila-accent)', label = 'Project' }: any) => (
  <div
    className={`rounded-ui-sm shadow-sm p-3 flex flex-col justify-between ${className}`}
    style={{ backgroundColor: color }}
  >
    <Folder size={ICON_SIZE.md} className="text-white/90" />
    <span className="text-ui-xs font-semibold text-white/95 mt-2">{label}</span>
  </div>
);

const PenStroke = ({ className = '', d = '', color = 'var(--mila-ink)' }: any) => (
  <svg viewBox="0 0 120 60" className={className} fill="none">
    <path
      d={d || 'M4 40 C 20 10, 40 55, 60 25 S 100 5, 116 30'}
      stroke={color}
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      opacity="0.85"
    />
  </svg>
);

const ConnectorArrow = ({ className = '', width = 160, height = 60, d, markerId }: any) => (
  <svg viewBox={`0 0 ${width} ${height}`} className={className} fill="none">
    <defs>
      <marker id={markerId} markerWidth="8" markerHeight="7" refX="7" refY="3.5" orient="auto">
        <polygon points="0 0, 8 3.5, 0 7" fill="var(--mila-c-400)" />
      </marker>
    </defs>
    <path
      d={d}
      stroke="var(--mila-c-400)"
      strokeWidth="2"
      markerEnd={`url(#${markerId})`}
    />
  </svg>
);

const HeroBoardMockup = () => (
  <div
    className="relative w-full max-w-5xl mx-auto rounded-xl border border-n-200 shadow-2xl shadow-black/10 overflow-hidden"
    style={{
      backgroundColor: 'var(--mila-n-150)',
      backgroundImage: 'radial-gradient(circle, var(--mila-n-300) 1.4px, transparent 1.4px)',
      backgroundSize: '22px 22px',
      height: 460
    }}
  >
    {/* connector arrows layer */}
    <ConnectorArrow
      className="absolute top-[120px] left-[220px] pointer-events-none"
      width={140} height={60}
      d="M 4 50 C 40 10, 90 40, 136 8"
      markerId="hero-arrow-1"
    />
    <ConnectorArrow
      className="absolute top-[210px] left-[520px] pointer-events-none"
      width={160} height={70}
      d="M 4 6 C 50 10, 90 60, 156 55"
      markerId="hero-arrow-2"
    />

    <MockNote className="absolute top-8 left-8 w-48 -rotate-2" lines={3} />
    <MockNote className="absolute top-12 left-[300px] w-44 rotate-1" color="var(--mila-n-100)" lines={2} />
    <MockChecklist className="absolute top-[190px] left-[40px] w-48 rotate-1" />

    <MockColumn className="absolute top-6 right-10 rotate-1" title="In progress" items={2} />

    <MockBoardTile
      className="absolute bottom-10 left-[60px] w-28 h-20 -rotate-2"
      color="var(--mila-c-500)"
      label="Research"
    />
    <MockImageCard className="absolute bottom-10 left-[230px] w-40 rotate-1" />

    <div className="absolute bottom-12 right-14 w-36 -rotate-1">
      <PenStroke className="w-full h-auto" />
    </div>

    <MockNote
      className="absolute bottom-24 right-[260px] w-40 rotate-2"
      color="var(--mila-n-100)"
      lines={2}
    />
  </div>
);

const NavLink = ({ href, children }: any) => (
  <a
    href={href}
    className="text-sm font-medium text-c-700 hover:text-ink transition-colors"
  >
    {children}
  </a>
);

const FeatureRow = ({ overline, title, body, reverse = false, visual }: any) => (
  <div
    className={`flex flex-col md:flex-row items-center gap-10 md:gap-16 ${
      reverse ? 'md:flex-row-reverse' : ''
    }`}
  >
    <div className="flex-1 max-w-md">
      <div className="text-xs font-bold uppercase tracking-wide text-accent mb-3">
        {overline}
      </div>
      <h3 className="text-3xl font-semibold text-ink mb-4" style={serif}>
        {title}
      </h3>
      <p className="text-c-700 leading-relaxed">{body}</p>
    </div>
    <div className="flex-1 w-full flex items-center justify-center">
      <div
        className="w-full max-w-sm rounded-xl border border-n-200 shadow-lg shadow-black/5 p-8 flex items-center justify-center"
        style={{
          backgroundColor: 'var(--mila-n-150)',
          backgroundImage: 'radial-gradient(circle, var(--mila-n-300) 1.3px, transparent 1.3px)',
          backgroundSize: '20px 20px',
          minHeight: 220
        }}
      >
        {visual}
      </div>
    </div>
  </div>
);

const useCases = [
  { icon: PenLine, label: 'Writing', blurb: 'Outline stories and drafts' },
  { icon: Gamepad2, label: 'Game development', blurb: 'Track mechanics and assets' },
  { icon: Palette, label: 'Design', blurb: 'Collect inspiration & mockups' },
  { icon: Search, label: 'Research', blurb: 'Gather sources and notes' },
  { icon: ImageIcon, label: 'Moodboards', blurb: 'Arrange visual references' },
  { icon: CalendarDays, label: 'Planning', blurb: 'Map out timelines and tasks' },
  { icon: Lightbulb, label: 'Brainstorming', blurb: 'Capture ideas as they come' },
  { icon: BookOpen, label: 'Personal wiki', blurb: 'Keep notes all in one place' }
];

export default function LandingPage({ onNavigate, registrationAllowed = false }: any) {
  const go = (path: any) => (e: any) => {
    e.preventDefault();
    onNavigate(path);
  };

  return (
    <div className="min-h-screen w-full overflow-y-auto bg-white text-ink scroll-smooth">
      {/* Sticky nav */}
      <header className="sticky top-0 z-float bg-white/90 backdrop-blur border-b border-n-150">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Logo size={32} />
            <span className="text-lg font-semibold" style={serif}>Milaboard</span>
          </div>
          <nav className="flex items-center gap-8 max-md:hidden">
            <NavLink href="#features">Features</NavLink>
            <NavLink href="#why">Why Milaboard</NavLink>
          </nav>
          <div className="flex items-center gap-3">
            <button
              onClick={go('/login')}
              className="text-sm font-medium text-c-700 hover:text-ink px-3 py-2 transition-colors"
            >
              Log in
            </button>
            {registrationAllowed && <button
              onClick={go('/register')}
              className="text-sm font-bold text-white bg-accent hover:bg-accent-hover px-4 py-2 rounded transition-colors"
            >
              Sign up
            </button>}
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="px-6 pt-20 pb-14 text-center bg-white">
        <h1
          className="text-[40px] md:text-[56px] leading-[1.1] font-semibold text-ink max-w-3xl mx-auto"
          style={serif}
        >
          Get organized. Stay creative.
        </h1>
        <p className="mt-6 text-lg text-c-700 max-w-xl mx-auto leading-relaxed">
          Milaboard is the easy, self-hosted tool for organizing your ideas and projects into visual boards.
        </p>
        {registrationAllowed ? <button
          onClick={go('/register')}
          className="mt-8 inline-block text-base font-bold text-white bg-accent hover:bg-accent-hover px-7 py-3.5 rounded transition-colors"
        >
          Sign up
        </button> : <p className="mt-8 text-sm text-c-600" role="status">Account creation is disabled by this server. You can still log in.</p>}
        <p className="mt-3 text-xs text-c-500">
          Self-hosted · Your board data is stored on your server
        </p>
      </section>

      {/* Hero board mockup */}
      <section className="px-6 pb-24">
        <HeroBoardMockup />
      </section>

      {/* Feature blocks */}
      <section id="features" className="px-6 py-24 bg-n-50">
        <div className="max-w-5xl mx-auto space-y-24">
          <FeatureRow
            overline="Notes & to-dos"
            title="Write things down"
            body="Quick notes, checklists and to-dos live right on the board, wherever you put them. Capture a thought the second it happens, without breaking your flow."
            visual={<MockChecklist className="w-56 rotate-1" />}
          />
          <FeatureRow
            overline="Visual boards"
            title="Organize everything spatially"
            body="Arrange notes, links, and columns on a canvas. Boards can contain other boards, so projects stay organized."
            reverse
            visual={
              <div className="grid grid-cols-2 gap-3 w-56">
                <MockBoardTile color="var(--mila-accent)" label="Design" className="h-24 -rotate-2" />
                <MockBoardTile color="var(--mila-c-500)" label="Research" className="h-24 rotate-2" />
                <MockNote className="col-span-2 rotate-1" lines={2} />
              </div>
            }
          />
          <FeatureRow
            overline="Draw & connect"
            title="Sketch your thinking"
            body="Draw directly on the board with the pen tool and connect ideas with arrows. Sometimes the fastest way to explain something is to just draw it."
            visual={
              <div className="relative w-56 h-32">
                <PenStroke className="absolute inset-0 w-full h-full" />
                <ConnectorArrow
                  className="absolute -bottom-2 left-4 w-32 h-16"
                  width={128} height={64}
                  d="M 4 50 C 40 10, 80 40, 120 10"
                  markerId="feature-arrow"
                />
              </div>
            }
          />
          <FeatureRow
            overline="Columns & structure"
            title="Add structure when you need it"
            body="Group cards into columns for lists, pipelines or moodboards; drag cards in and out freely. Structure when you want it, freedom when you don't."
            reverse
            visual={<MockColumn className="rotate-1" title="Backlog" items={3} />}
          />
        </div>
      </section>

      {/* Use cases */}
      <section className="px-6 py-24 bg-white">
        <div className="max-w-5xl mx-auto text-center">
          <h2 className="text-3xl md:text-4xl font-semibold text-ink" style={serif}>
            Made for every kind of project
          </h2>
          <div className="mt-14 grid grid-cols-2 md:grid-cols-4 gap-6 text-left">
            {useCases.map(({ icon: Icon, label, blurb }: any) => (
              <div
                key={label}
                className="p-5 rounded-lg border border-n-150 hover:border-c-300 transition-colors"
              >
                <div className="w-10 h-10 rounded-full bg-n-100 flex items-center justify-center mb-3">
                  <Icon size={ICON_SIZE.lg} className="text-accent" />
                </div>
                <div className="font-semibold text-ink text-sm">{label}</div>
                <div className="text-xs text-c-500 mt-1 leading-relaxed">{blurb}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Why Milaboard / trust */}
      <section id="why" className="px-6 py-24 bg-ink text-white">
        <div className="max-w-5xl mx-auto text-center">
          <h2 className="text-3xl md:text-4xl font-semibold" style={serif}>
            Your ideas, your server.
          </h2>
          <div className="mt-14 grid grid-cols-1 md:grid-cols-3 gap-10">
            <div>
              <div className="w-12 h-12 rounded-full bg-white/10 flex items-center justify-center mx-auto mb-4">
                <Server size={ICON_SIZE.xl} className="text-white" />
              </div>
              <h3 className="font-semibold text-lg mb-2">Self-hosted</h3>
              <p className="text-sm text-white/70 leading-relaxed">
                Runs on your own machine, with no cloud required.
              </p>
            </div>
            <div>
              <div className="w-12 h-12 rounded-full bg-white/10 flex items-center justify-center mx-auto mb-4">
                <Heart size={ICON_SIZE.xl} className="text-white" />
              </div>
              <h3 className="font-semibold text-lg mb-2">Board sharing</h3>
              <p className="text-sm text-white/70 leading-relaxed">
                Invite people to a board as viewers or editors.
              </p>
            </div>
            <div>
              <div className="w-12 h-12 rounded-full bg-white/10 flex items-center justify-center mx-auto mb-4">
                <Lock size={ICON_SIZE.xl} className="text-white" />
              </div>
              <h3 className="font-semibold text-lg mb-2">Data location</h3>
              <p className="text-sm text-white/70 leading-relaxed">
                Saved boards stay on the server you run. Pending edits may also be stored in this browser for recovery.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="px-6 py-24 bg-n-100 text-center">
        <h2 className="text-3xl md:text-4xl font-semibold text-ink" style={serif}>
          Start organizing today
        </h2>
        <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-4">
          {registrationAllowed && <button
            onClick={go('/register')}
            className="text-base font-bold text-white bg-accent hover:bg-accent-hover px-7 py-3.5 rounded transition-colors"
          >
            Sign up
          </button>}
          <button
            onClick={go('/login')}
            className="text-sm font-semibold text-c-700 hover:text-ink transition-colors"
          >
            Log in
          </button>
        </div>
      </section>

      {/* Footer */}
      <footer className="px-6 py-12 bg-white border-t border-n-150">
        <div className="max-w-5xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-2.5">
            <Logo size={26} />
            <span className="font-semibold" style={serif}>Milaboard</span>
          </div>
          <p className="text-xs text-c-500">Self-hosted · Open ideas board</p>
          <div className="flex items-center gap-6 text-xs text-c-500">
            <button onClick={go('/login')} className="hover:text-c-700 transition-colors">Log in</button>
            {registrationAllowed && <button onClick={go('/register')} className="hover:text-c-700 transition-colors">Sign up</button>}
            <a href="https://github.com/xameryn/milaboard" target="_blank" rel="noreferrer" className="hover:text-c-700 transition-colors inline-flex items-center gap-1">
              <Github size={ICON_SIZE.sm} /> GitHub
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
