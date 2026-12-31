import crypto from 'node:crypto';
import express from 'express';

export const MCP_SERVER_INFO = {
  name: 'productive-registry',
  title: 'Productive Registry MCP',
  version: '1.0.0',
};

const SUPPORTED_PROTOCOL_VERSIONS = new Set([
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
]);
const DEFAULT_PROTOCOL_VERSION = '2025-03-26';
const DEFAULT_PUBLIC_URL = 'https://productive-registry.cloud.run';

const STARTER_PROFILES = [
  {
    id: 'school-junior',
    category: 'School (Class 1–12)',
    name: 'Class 1–5 · Junior Study & Fun',
    tagline: 'Primary School · Gentle Routine',
    description:
      'Short, joyful focus blocks for reading, math games, homework, and outdoor play with simple labels and a low screen cap.',
  },
  {
    id: 'school-middle',
    category: 'School (Class 1–12)',
    name: 'Class 6–10 · School & Foundation',
    tagline: 'Middle & High School · NCERT + Habits',
    description:
      'Balanced routine combining school homework, textbook mastery, weak-topic catch-up, and timed sample papers.',
  },
  {
    id: 'jee-cbse',
    category: 'School (Class 1–12)',
    name: 'Class 11–12 · JEE Main + CBSE',
    tagline: 'Physics Wallah · 3-Block Study OS',
    description:
      'Structured 3-block setup for Class 12 boards, JEE Main PYQs, Class 11 bridge prerequisites, and a strict error log.',
  },
  {
    id: 'neet-ug',
    category: 'School (Class 1–12)',
    name: 'Class 11–12 · NEET UG (Medical)',
    tagline: 'NCERT-First · Biology + PC',
    description:
      'NCERT active recall for Biology paired with Physics and Chemistry PYQs, mistake tracking, and steady daily blocks.',
  },
  {
    id: 'college-higher',
    category: 'Higher Studies',
    name: 'Degree, PG & Research',
    tagline: 'University · Labs, Papers & Exams',
    description:
      'Deep focus blocks for lectures, lab reports, reading papers, assignments, and semester exam prep.',
  },
  {
    id: 'skilled-worker',
    category: 'Work & Skills',
    name: 'Skilled Work, Craft & Freelance',
    tagline: 'Non-Study · Daily Discipline & Output',
    description:
      'Exam-free disciplined workspace for trades, craft, business operations, client deliverables, and daily habit consistency.',
  },
  {
    id: 'coding-career',
    category: 'Work & Skills',
    name: 'Coding & Career Prep',
    tagline: 'Software Engineering · Deep Work OS',
    description:
      'Tracks DSA/system design, real projects, interview drills, bug lessons, and protected deep-work hours.',
  },
  {
    id: 'personal-goals',
    category: 'Personal',
    name: 'General Personal Goals',
    tagline: 'Exam-Free · Life, Work & Habits',
    description:
      'Simple daily system for personal growth, fitness, reading, hobbies, and consistent execution.',
  },
  {
    id: 'blank-custom',
    category: 'Personal',
    name: 'Start Blank (Custom OS)',
    tagline: 'Minimal Slate · Build Your Own System',
    description:
      'Clean minimal starting point where you define every subject, category, block, and label yourself.',
  },
];

const THEMES = [
  { id: 'calm', name: 'Minimal Studio', mode: 'light', note: 'Main theme · soft gray canvas, white cards, matte charcoal accents' },
  { id: 'paper', name: 'Pure White', mode: 'light', note: 'Gallery white canvas with crisp hairline dividers' },
  { id: 'night', name: 'Soft Charcoal', mode: 'dark', note: 'Quiet matte dark twin for evening focus' },
  { id: 'cyan', name: 'Sky Minimal', mode: 'light', note: 'Whisper-gray canvas with slate-blue highlights' },
  { id: 'magenta', name: 'Lavender Minimal', mode: 'light', note: 'Soft neutral canvas with calm plum-slate highlights' },
  { id: 'lime', name: 'Mint Minimal', mode: 'light', note: 'Muted mist canvas with quiet pine-slate tones' },
];

const GRILL_BANK = [
  { id: 'gq-chem-goc-1', subject: 'Chemistry', chapter: 'General Organic Chemistry (GOC)', level: 'JEE Main', question: 'Compare the stability order of 3°, 2°, and 1° carbocations and state the primary electronic effect responsible.', answer: '3° > 2° > 1° > CH₃⁺. Driven primarily by hyperconjugation (number of α-H atoms: 9, 6, 3, 0) reinforced by +I inductive effect.', formulaCue: 'Stability ∝ α-H count (hyperconjugation) & resonance' },
  { id: 'gq-chem-goc-2', subject: 'Chemistry', chapter: 'General Organic Chemistry (GOC)', level: 'Board', question: 'Why is phenol more acidic than ethanol even though both contain an –OH group?', answer: 'Phenoxide ion is resonance-stabilized with negative charge delocalized over the benzene ring, whereas ethoxide ion has localized negative charge destabilized by the +I effect of the ethyl group.' },
  { id: 'gq-chem-iso-1', subject: 'Chemistry', chapter: 'Isomerism', level: 'JEE Main', question: 'State the two necessary conditions for a molecule to show optical isomerism (chirality).', answer: '1) The molecule must lack a Plane of Symmetry (POS) and Center of Symmetry (COS). 2) It must be non-superimposable on its mirror image.' },
  { id: 'gq-chem-hc-1', subject: 'Chemistry', chapter: 'Hydrocarbons', level: 'Board', question: 'State Markovnikov’s rule and mention when the anti-Markovnikov (peroxide/Kharasch) effect applies.', answer: 'In addition of HX to an unsymmetrical alkene, the negative part attaches to the carbon with fewer hydrogen atoms. Anti-Markovnikov addition occurs specifically with HBr in the presence of organic peroxide via a free-radical mechanism.' },
  { id: 'gq-chem-sol-1', subject: 'Chemistry', chapter: 'Solutions', level: 'Board', question: 'Write Raoult’s law for a solution of volatile liquids and define an ideal solution.', answer: 'Partial vapor pressure of each component is directly proportional to its mole fraction: p₁ = p₁° x₁. An ideal solution obeys Raoult’s law over all concentrations with ΔH_mix = 0 and ΔV_mix = 0.', formulaCue: 'p_total = p₁° x₁ + p₂° x₂' },
  { id: 'gq-chem-ech-1', subject: 'Chemistry', chapter: 'Electrochemistry', level: 'JEE Main', question: 'Write the Nernst equation at 298 K and explain what happens to E_cell at equilibrium.', answer: 'At 298 K, E_cell = E°_cell − (0.0591 / n) log₁₀ Q. At equilibrium, E_cell = 0 and Q = K_c, so E°_cell = (0.0591 / n) log₁₀ K_c.', formulaCue: 'E_cell = E°_cell − (0.0591 / n) log₁₀ Q' },
  { id: 'gq-chem-kin-1', subject: 'Chemistry', chapter: 'Chemical Kinetics', level: 'Board', question: 'How does the half-life of a first-order reaction depend on initial concentration [R]₀?', answer: 'It is completely independent of initial concentration [R]₀. For a zero-order reaction, t₁/₂ is directly proportional to [R]₀.', formulaCue: 'First-order: t₁/₂ = 0.693 / k' },
  { id: 'gq-chem-bond-1', subject: 'Chemistry', chapter: 'Chemical Bonding', level: 'JEE Main', question: 'Predict the hybridization, geometry, and bond angle distortion in NH₃ vs H₂O.', answer: 'Both are sp³ hybridized (tetrahedral electron geometry). NH₃ has 1 lone pair (trigonal pyramidal, ~107°). H₂O has 2 lone pairs (bent/V-shaped, ~104.5°) due to stronger lp–lp repulsion.' },
  { id: 'gq-phy-nlm-1', subject: 'Physics', chapter: 'Laws of Motion (NLM)', level: 'JEE Main', question: 'When analyzing a block in a non-inertial frame (e.g. accelerating elevator), how do you apply a pseudo force?', answer: 'Apply F_pseudo = −m · a_frame opposite to the frame’s acceleration on the object’s free-body diagram, then apply Newton’s 2nd law normally.', formulaCue: 'F_pseudo = −m · a_frame' },
  { id: 'gq-phy-wep-1', subject: 'Physics', chapter: 'Work, Power & Energy', level: 'JEE Main', question: 'State the Work-Energy Theorem and when you can use it even in the presence of friction.', answer: 'Net work done by ALL forces (conservative, non-conservative, and external) equals change in kinetic energy: W_net = ΔK. It always holds, including when friction acts.', formulaCue: 'W_c + W_nc + W_ext = K_f − K_i' },
  { id: 'gq-phy-thermo-1', subject: 'Physics', chapter: 'Thermodynamics & KTG', level: 'JEE Main', question: 'State the First Law of Thermodynamics with physics sign convention and evaluate ΔU for an isothermal ideal gas process.', answer: 'ΔQ = ΔU + ΔW (heat supplied = internal energy rise + work done BY the gas). For an isothermal process of an ideal gas, ΔT = 0 so ΔU = 0 and ΔQ = ΔW.', formulaCue: 'ΔQ = ΔU + ΔW, U = (f/2) nRT' },
  { id: 'gq-phy-grav-1', subject: 'Physics', chapter: 'Gravitation', level: 'JEE Main', question: 'How is escape velocity related to orbital velocity near Earth’s surface?', answer: 'Escape velocity v_e = √(2GM/R) = √2 · v_o, where v_o = √(GM/R) ≈ 7.9 km/s and v_e ≈ 11.2 km/s.', formulaCue: 'v_e = √2 · v_o' },
  { id: 'gq-phy-kin-1', subject: 'Physics', chapter: 'Kinematics', level: 'JEE Main', question: 'In projectile motion on level ground, at what angle is horizontal range maximum, and which two angles share equal range?', answer: 'Range is maximum at θ = 45° (R_max = u²/g). Complementary angles θ and (90° − θ) give the same horizontal range.', formulaCue: 'R = (u² sin 2θ) / g' },
  { id: 'gq-phy-shm-1', subject: 'Physics', chapter: 'Simple Harmonic Motion (SHM)', level: 'JEE Main', question: 'At which position in SHM is speed maximum, and at which position is acceleration magnitude maximum?', answer: 'Speed is maximum at the mean position (x = 0, v_max = Aω). Acceleration magnitude is maximum at extreme positions (x = ±A, a_max = Aω²).', formulaCue: 'a = −ω² x, v = ω√(A² − x²)' },
  { id: 'gq-phy-elec-1', subject: 'Physics', chapter: 'Electrostatics & Capacitance', level: 'Board', question: 'State Gauss’s Law and explain why electric field inside a hollow uniformly charged spherical shell is zero.', answer: 'Total electric flux through a closed surface equals q_enclosed / ε₀. For a spherical Gaussian surface inside the hollow shell (r < R), q_enclosed = 0, so by spherical symmetry E = 0.', formulaCue: '∮ E · dA = q_in / ε₀' },
  { id: 'gq-phy-curr-1', subject: 'Physics', chapter: 'Current Electricity', level: 'Board', question: 'Write the relation between drift velocity and electric current, and explain how resistivity of a conductor changes with temperature.', answer: 'I = n e A v_d. As temperature rises, collision frequency increases so relaxation time τ decreases, increasing resistivity ρ = m / (n e² τ) for metals.', formulaCue: 'I = n e A v_d, ρ = m / (n e² τ)' },
  { id: 'gq-phy-mag-1', subject: 'Physics', chapter: 'Moving Charges & Magnetism', level: 'Board', question: 'When a charged particle enters a uniform magnetic field perpendicularly, why does its speed stay constant?', answer: 'Magnetic force F = q(v × B) is always perpendicular to velocity v, so work done F · v = 0. It changes only direction, producing circular motion of radius r = mv / (qB).', formulaCue: 'r = mv / (qB), T = 2πm / (qB)' },
  { id: 'gq-math-trig-1', subject: 'Mathematics', chapter: 'Trigonometry', level: 'JEE Main', question: 'Write the three standard identities for cos 2x.', answer: 'cos 2x = cos²x − sin²x = 2cos²x − 1 = 1 − 2sin²x = (1 − tan²x) / (1 + tan²x).', formulaCue: '1 + cos 2x = 2cos²x, 1 − cos 2x = 2sin²x' },
  { id: 'gq-math-srf-1', subject: 'Mathematics', chapter: 'Sets, Relations & Functions', level: 'Board', question: 'What three properties must a relation R on set A satisfy to be an equivalence relation?', answer: '1) Reflexive: (a, a) ∈ R for all a ∈ A. 2) Symmetric: (a, b) ∈ R ⇒ (b, a) ∈ R. 3) Transitive: (a, b) and (b, c) ∈ R ⇒ (a, c) ∈ R.' },
  { id: 'gq-math-lim-1', subject: 'Mathematics', chapter: 'Limits & Derivatives', level: 'JEE Main', question: 'State the three key standard limits as x → 0 involving sin x, (eˣ − 1), and ln(1 + x).', answer: 'lim (sin x)/x = 1, lim (eˣ − 1)/x = 1, and lim ln(1 + x)/x = 1 (all as x → 0, x in radians).', formulaCue: 'lim_{x→0} (1 − cos x)/x² = 1/2' },
  { id: 'gq-math-mat-1', subject: 'Mathematics', chapter: 'Matrices & Determinants', level: 'Board', question: 'When does a square matrix A have an inverse, and what is the formula for A⁻¹?', answer: 'A is invertible iff it is non-singular (det(A) ≠ 0). Then A⁻¹ = adj(A) / |A|.', formulaCue: 'A · adj(A) = |A| · I, |adj(A)| = |A|^{n−1}' },
  { id: 'gq-math-cont-1', subject: 'Mathematics', chapter: 'Continuity & Differentiability', level: 'Board', question: 'Does differentiability at a point imply continuity? What about the converse?', answer: 'Yes: every differentiable function is continuous. Converse is FALSE (counterexample: f(x) = |x| is continuous at x = 0 but not differentiable due to sharp corner).' },
  { id: 'gq-math-int-1', subject: 'Mathematics', chapter: 'Integrals', level: 'JEE Main', question: 'State King’s Property for definite integrals from a to b.', answer: '∫_a^b f(x) dx = ∫_a^b f(a + b − x) dx. Adding original and transformed integrals frequently cancels variables and gives constant integrands.', formulaCue: '∫_0^a f(x) dx = ∫_0^a f(a − x) dx' },
  { id: 'gq-eng-1', subject: 'English', chapter: 'Flamingo, Vistas & Writing Skills', level: 'Board', question: 'What are the essential structural components of a formal CBSE Class 12 Notice?', answer: 'Enclosed in a box: Name of issuing authority, word “NOTICE” centered, date (left), concise heading, crisp body (Who/What/When/Where/Whom to contact, ~50 words), signature, name & designation.' },
  { id: 'gq-pe-1', subject: 'Physical Education', chapter: 'Planning in Sports & Core Units', level: 'Board', question: 'For a knock-out tournament with N = 13 teams, calculate total matches, number of byes, and teams in the upper/lower half.', answer: 'Total matches = N − 1 = 12. Next power of 2 is 16, so total byes = 16 − 13 = 3. Upper half = (N + 1)/2 = 7 teams; lower half = (N − 1)/2 = 6 teams.', formulaCue: 'Matches = N − 1, Byes = 2ᵏ − N' },
];

const APP_GUIDE_MD = `# Productive Registry — Quick Guide

Live App: ${DEFAULT_PUBLIC_URL}
MCP Endpoint (Streamable HTTP): ${DEFAULT_PUBLIC_URL}/mcp

## Core Tabs
- **Today**: Dynamic execution blocks, 24-hour budget bar, live session timer, lecture/task desk, leisure cap, streak & 14-day consistency grid.
- **Syllabus & Roadmap**: Track chapters/modules across statuses (Done, Needs Practice, Priority Pending, Backlog) with bridge & high-priority flags.
- **Tests & Error Log**: Log mock scores and mistake takeaways to turn weak spots into revision targets.
- **Grill Me**: Timed active-recall flashcards mixing open error log entries, custom cards, and the built-in 25-card PCM/English/PE bank.
- **AI**: Free-first hub featuring **Local Coach** (offline), **YouTube Focus** (distraction-free embed + timestamp jump pills), **NotebookLM Studio** (local study guide + 2-host audio overview), and **Local AI** (on-device WebGPU Gemma via \`@litert-lm/core\` with OPFS caching + optional OpenJarvis / Ollama / LiteRT-LM server).
- **Customize**: 6 themes, 9 starter profiles (Class 1–5 through Degree, Skilled Work & Coding), module visibility, labels, blocks, and JSON backup import/export.

## Data Privacy Note
Personal study logs and cards are stored privately in each user's browser \`localStorage\` — this remote MCP endpoint cannot read your browser directly. Export a JSON backup in **Customize** and pass it to \`analyze_workspace_snapshot\` whenever you want an AI client to analyze your real data.
`;

function clampNum(val, fallback, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function asStringArray(val, limit = 12) {
  if (!Array.isArray(val)) return [];
  return val
    .map((x) => String(x ?? '').trim())
    .filter(Boolean)
    .slice(0, limit);
}

function parseTimestamp(label) {
  const parts = String(label).split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function parseYouTubeUrl(raw) {
  const input = String(raw ?? '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(input)) {
    return {
      isValid: true,
      videoId: input,
      playlistId: null,
      startSeconds: 0,
      canonicalUrl: `https://www.youtube.com/watch?v=${input}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${input}?rel=0&modestbranding=1`,
    };
  }
  try {
    const u = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    const playlistId = u.searchParams.get('list');
    let videoId = null;

    if (host === 'youtu.be') {
      const seg = u.pathname.split('/').filter(Boolean)[0] || '';
      if (/^[A-Za-z0-9_-]{11}$/.test(seg)) videoId = seg;
    } else if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      if (u.pathname === '/watch') {
        const v = u.searchParams.get('v') || '';
        if (/^[A-Za-z0-9_-]{11}$/.test(v)) videoId = v;
      } else {
        const parts = u.pathname.split('/').filter(Boolean);
        if (['embed', 'shorts', 'live', 'v'].includes(parts[0] || '') && /^[A-Za-z0-9_-]{11}$/.test(parts[1] || '')) {
          videoId = parts[1];
        }
      }
    }

    if (!videoId && !playlistId) return { isValid: false };

    const tParam = u.searchParams.get('t') || u.searchParams.get('start') || '';
    let startSeconds = 0;
    if (/^\d+$/.test(tParam)) startSeconds = Number(tParam);
    else if (tParam) {
      const h = tParam.match(/(\d+)h/i);
      const m = tParam.match(/(\d+)m/i);
      const s = tParam.match(/(\d+)s/i);
      startSeconds =
        (h ? Number(h[1]) * 3600 : 0) +
        (m ? Number(m[1]) * 60 : 0) +
        (s ? Number(s[1]) : 0);
    }

    const params = new URLSearchParams({ rel: '0', modestbranding: '1' });
    if (startSeconds > 0) params.set('start', String(startSeconds));
    let embedUrl;
    if (videoId) {
      if (playlistId) params.set('list', playlistId);
      embedUrl = `https://www.youtube-nocookie.com/embed/${videoId}?${params.toString()}`;
    } else {
      params.set('list', playlistId);
      embedUrl = `https://www.youtube-nocookie.com/embed/videoseries?${params.toString()}`;
    }

    const canonicalUrl = videoId
      ? `https://www.youtube.com/watch?v=${videoId}${playlistId ? `&list=${playlistId}` : ''}`
      : `https://www.youtube.com/playlist?list=${playlistId}`;

    return { isValid: true, videoId, playlistId, startSeconds, canonicalUrl, embedUrl };
  } catch {
    return { isValid: false };
  }
}

function extractTimestamps(notes) {
  const out = [];
  const regex = /\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?\s*[-–:]?\s*([^\n]{0,120})/g;
  const text = String(notes ?? '');
  let match;
  while ((match = regex.exec(text)) !== null && out.length < 30) {
    out.push({
      label: match[1],
      seconds: parseTimestamp(match[1]),
      snippet: match[2].trim() || 'Bookmark',
    });
  }
  return out;
}

function generateCardsFromText(notes, defaultSubject = 'General', maxCards = 6) {
  const text = String(notes ?? '').slice(0, 20000).trim();
  const limit = clampNum(maxCards, 6, 1, 15);
  const lines = text
    .split(/\n+/)
    .map((l) => l.replace(/^\s*[-*•\d.)]+\s*/, '').trim())
    .filter((l) => l.length >= 16);

  const cards = [];
  const seen = new Set();

  for (const line of lines) {
    if (cards.length >= limit) break;
    // Pattern: "Term: definition" or "Term — definition"
    const defMatch = line.match(/^([^:—–]{2,55})\s*[:—–]\s*(.{12,})$/);
    if (defMatch) {
      const term = defMatch[1].replace(/\*\*/g, '').trim();
      const def = defMatch[2].replace(/\*\*/g, '').trim();
      const key = term.toLowerCase();
      if (!seen.has(key) && term.split(/\s+/).length <= 7) {
        seen.add(key);
        cards.push({
          subject: defaultSubject,
          question: `What is ${term}?`,
          answer: def,
          hint: term.split(/\s+/)[0],
        });
        continue;
      }
    }
    // Pattern: "X is defined as Y" / "X equals Y"
    const isMatch = line.match(/^([A-Z][^.;]{2,45})\s+(?:is defined as|is|are|equals|states that)\s+(.{14,})$/i);
    if (isMatch) {
      const subj = isMatch[1].replace(/\*\*/g, '').trim();
      const pred = isMatch[2].replace(/\*\*/g, '').trim();
      const key = subj.toLowerCase();
      if (!seen.has(key) && subj.split(/\s+/).length <= 6) {
        seen.add(key);
        cards.push({
          subject: defaultSubject,
          question: `Explain: ${subj}`,
          answer: line.replace(/\*\*/g, ''),
          hint: pred.split(/\s+/).slice(0, 3).join(' ') + '…',
        });
      }
    }
  }

  // Fallback sentence-based recall cards
  if (cards.length < limit) {
    const sentences = text
      .replace(/\s+/g, ' ')
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 30 && s.length <= 260);
    for (const s of sentences) {
      if (cards.length >= limit) break;
      const key = s.slice(0, 32).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const words = s.split(' ');
      const cue = words.slice(0, Math.min(4, words.length)).join(' ');
      cards.push({
        subject: defaultSubject,
        question: `Recall the full rule or point starting with "${cue}…".`,
        answer: s.replace(/\*\*/g, ''),
        hint: cue,
      });
    }
  }

  return cards;
}

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const TOOLS = [
  {
    name: 'get_app_info',
    title: 'Get Productive Registry Info',
    description:
      'Returns the live Productive Registry URL, MCP endpoint, available themes, key features, and privacy/storage model.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'list_profiles',
    title: 'List Starter Profiles',
    description:
      'Lists Productive Registry starter profiles (Class 1–5, Class 6–10, JEE/CBSE, NEET, Degree/PG, Skilled Work, Coding, Personal, Blank).',
    inputSchema: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          description: 'Optional filter: "School (Class 1–12)", "Higher Studies", "Work & Skills", or "Personal".',
        },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'calculate_24h_budget',
    title: 'Calculate 24-Hour Daily Budget',
    description:
      'Calculates available focus hours, planned block hours, leisure cap, and life margin inside a 24-hour day.',
    inputSchema: {
      type: 'object',
      properties: {
        sleepHours: { type: 'number', description: 'Hours of sleep (default 8.5).' },
        breaksHours: { type: 'number', description: 'Gym/recovery/breaks hours (default 2).' },
        leisureCapMin: { type: 'number', description: 'Daily leisure/screen budget in minutes (default 60).' },
        blockHours: {
          type: 'array',
          items: { type: 'number' },
          description: 'Planned execution block durations in hours (default [3, 2.75, 1.75]).',
        },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'plan_3block_day',
    title: 'Plan a 3-Block Day',
    description:
      'Generates a calm, balanced 3-block daily plan tailored to the user’s subjects, focus hours, pending topics, open errors, or low-energy minimum viable day (MVD).',
    inputSchema: {
      type: 'object',
      properties: {
        subjects: {
          type: 'array',
          items: { type: 'string' },
          description: 'Active subjects or work areas (e.g. ["Physics", "Chemistry", "Maths"]).',
        },
        focusHours: { type: 'number', description: 'Total focus hours available today (0.5–14, default 6).' },
        pendingTopics: {
          type: 'array',
          items: { type: 'string' },
          description: 'Pending chapters or tasks to prioritize.',
        },
        openErrors: {
          type: 'array',
          items: { type: 'string' },
          description: 'Open mistakes or weak spots to review.',
        },
        lowEnergyMvd: {
          type: 'boolean',
          description: 'If true, generates a gentle Minimum Viable Day fallback plan.',
        },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'query_grill_bank',
    title: 'Query Grill Me Question Bank',
    description:
      'Searches or samples active-recall flashcards from the built-in 25-card Productive Registry Grill Me bank (Physics, Chemistry, Mathematics, English, Physical Education).',
    inputSchema: {
      type: 'object',
      properties: {
        subject: { type: 'string', description: 'Optional subject filter (Physics, Chemistry, Mathematics, English, Physical Education).' },
        level: { type: 'string', description: 'Optional level filter (e.g. "JEE Main" or "Board").' },
        keyword: { type: 'string', description: 'Optional search keyword across chapter, question, and answer.' },
        limit: { type: 'number', description: 'Maximum cards to return (1–25, default 5).' },
        hideAnswers: { type: 'boolean', description: 'If true, omits reference answers for live oral quizzing.' },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'generate_recall_cards',
    title: 'Generate Flashcards from Notes',
    description:
      'Converts study notes, definitions, or lecture transcripts into structured active-recall flashcards locally with zero API fee.',
    inputSchema: {
      type: 'object',
      properties: {
        notes: { type: 'string', description: 'Raw study notes or transcript text (at least ~30 characters).' },
        subject: { type: 'string', description: 'Subject or category tag (default "General").' },
        maxCards: { type: 'number', description: 'Maximum flashcards to generate (1–15, default 6).' },
      },
      required: ['notes'],
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'parse_youtube_link',
    title: 'Parse YouTube Focus Link',
    description:
      'Extracts video ID, playlist ID, start timestamp, privacy-enhanced embed URL, and optional clickable timestamp markers from notes.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'YouTube watch, youtu.be, Shorts, live, playlist URL, or 11-character ID.' },
        notes: { type: 'string', description: 'Optional timestamped notes like "[04:32] Gauss Law derivation".' },
      },
      required: ['url'],
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'analyze_workspace_snapshot',
    title: 'Analyze Exported Workspace Backup',
    description:
      'Analyzes a JSON backup exported from Productive Registry (Customize → Backups) to summarize progress, open errors, priority items, and next recommended actions.',
    inputSchema: {
      type: 'object',
      properties: {
        snapshot: {
          type: 'object',
          description: 'Parsed JSON object from a Productive Registry backup export.',
        },
      },
      required: ['snapshot'],
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
];

const RESOURCES = [
  {
    uri: 'productive-registry://guide',
    name: 'Productive Registry Guide',
    description: 'Overview of tabs, features, AI tools, and local-first privacy architecture.',
    mimeType: 'text/markdown',
  },
  {
    uri: 'productive-registry://profiles',
    name: 'Starter Profiles',
    description: 'JSON list of all 9 built-in starter profiles for Class 1–12, higher studies, work, and personal goals.',
    mimeType: 'application/json',
  },
  {
    uri: 'productive-registry://themes',
    name: 'Themes',
    description: 'JSON list of the 6 minimalist themes (Minimal Studio main theme + 5 alternatives).',
    mimeType: 'application/json',
  },
  {
    uri: 'productive-registry://grill-bank',
    name: 'Grill Me Question Bank',
    description: 'Full 25-card active-recall question bank across Physics, Chemistry, Mathematics, English, and PE.',
    mimeType: 'application/json',
  },
];

const PROMPTS = [
  {
    name: 'daily_briefing',
    description: 'Creates a calm 3-block daily focus briefing using Productive Registry rules.',
    arguments: [
      { name: 'subjects', description: 'Comma-separated subjects or focus areas', required: false },
      { name: 'focusHours', description: 'Available focus hours today (e.g. 6)', required: false },
      { name: 'pendingTopics', description: 'Comma-separated pending chapters/tasks', required: false },
    ],
  },
  {
    name: 'quiz_me_round',
    description: 'Runs an interactive active-recall Grill Me round one question at a time.',
    arguments: [
      { name: 'subject', description: 'Subject (Physics, Chemistry, Mathematics, English, Physical Education)', required: false },
      { name: 'level', description: 'Level (JEE Main or Board)', required: false },
      { name: 'count', description: 'Number of questions (default 5)', required: false },
    ],
  },
];

function okTool(payload, textOverride) {
  return {
    content: [
      {
        type: 'text',
        text: textOverride ?? JSON.stringify(payload, null, 2),
      },
    ],
    structuredContent: payload,
    isError: false,
  };
}

function errTool(message) {
  return {
    content: [{ type: 'text', text: message }],
    isError: true,
  };
}

function executeTool(name, rawArgs = {}, publicBaseUrl = DEFAULT_PUBLIC_URL) {
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};

  switch (name) {
    case 'get_app_info': {
      const payload = {
        name: 'Productive Registry',
        liveUrl: publicBaseUrl,
        mcpUrl: `${publicBaseUrl}/mcp`,
        discoveryUrl: `${publicBaseUrl}/.well-known/mcp.json`,
        profileCount: STARTER_PROFILES.length,
        themeCount: THEMES.length,
        grillBankCount: GRILL_BANK.length,
        defaultTheme: 'Minimal Studio (calm)',
        storageModel:
          'Local-first browser localStorage. Personal logs never leave the browser unless exported as JSON and passed to analyze_workspace_snapshot.',
        features: [
          'Today (Dynamic execution blocks, 24h budget bar, session timer, streak)',
          'Syllabus & Roadmap tracker',
          'Tests & Error Log',
          'Grill Me active-recall flashcards',
          'AI hub (Local Coach, YouTube Focus, NotebookLM Studio, on-device WebGPU Gemma with OPFS caching, OpenJarvis/Ollama/LiteRT-LM bridge)',
          'Customize (6 themes, 9 starter profiles, modular toggles, JSON backup)',
        ],
      };
      return okTool(payload);
    }

    case 'list_profiles': {
      const cat = typeof args.category === 'string' ? args.category.trim().toLowerCase() : '';
      const filtered = cat
        ? STARTER_PROFILES.filter(
            (p) =>
              p.category.toLowerCase().includes(cat) ||
              p.name.toLowerCase().includes(cat) ||
              p.id.toLowerCase().includes(cat)
          )
        : STARTER_PROFILES;
      return okTool({ count: filtered.length, profiles: filtered });
    }

    case 'calculate_24h_budget': {
      const sleepHours = clampNum(args.sleepHours, 8.5, 0, 18);
      const breaksHours = clampNum(args.breaksHours, 2, 0, 12);
      const leisureCapMin = clampNum(args.leisureCapMin, 60, 0, 600);
      const leisureHours = Number((leisureCapMin / 60).toFixed(2));
      const rawBlocks = Array.isArray(args.blockHours) && args.blockHours.length > 0
        ? args.blockHours.slice(0, 12).map((h) => clampNum(h, 0, 0, 16))
        : [3, 2.75, 1.75];
      const plannedBlockHours = Number(rawBlocks.reduce((a, b) => a + b, 0).toFixed(2));
      const availableFocusHours = Number(Math.max(0, 24 - sleepHours - breaksHours - leisureHours).toFixed(2));
      const marginHours = Number((availableFocusHours - plannedBlockHours).toFixed(2));
      const payload = {
        sleepHours,
        breaksHours,
        leisureCapMin,
        leisureHours,
        availableFocusHours,
        blockHours: rawBlocks,
        plannedBlockHours,
        marginHours,
        overbooked: marginHours < 0,
        status:
          marginHours < 0
            ? `Overbooked by ${Math.abs(marginHours)}h — trim blocks or leisure cap.`
            : `Balanced with ${marginHours}h margin for meals, transitions, and rest.`,
      };
      return okTool(payload);
    }

    case 'plan_3block_day': {
      const subjects = asStringArray(args.subjects, 8);
      const activeSubjects = subjects.length > 0 ? subjects : ['Core Focus', 'Practice', 'Revision'];
      const pending = asStringArray(args.pendingTopics, 10);
      const errors = asStringArray(args.openErrors, 6);
      const mvd = Boolean(args.lowEnergyMvd);
      const totalHrs = mvd ? clampNum(args.focusHours, 1.5, 0.5, 3) : clampNum(args.focusHours, 6, 1, 14);

      const b1Hrs = Number((totalHrs * 0.45).toFixed(2));
      const b2Hrs = Number((totalHrs * 0.35).toFixed(2));
      const b3Hrs = Number(Math.max(0.25, totalHrs - b1Hrs - b2Hrs).toFixed(2));

      const blocks = [
        {
          block: 1,
          label: mvd ? 'Gentle Start (MVD)' : 'Morning Peak Focus',
          hours: b1Hrs,
          subject: activeSubjects[0],
          goal: pending[0] || `Deep work on ${activeSubjects[0]}`,
        },
        {
          block: 2,
          label: mvd ? 'Light Practice (MVD)' : 'Afternoon Active Practice',
          hours: b2Hrs,
          subject: activeSubjects[1] || activeSubjects[0],
          goal: pending[1] || `Active problems / output in ${activeSubjects[1] || activeSubjects[0]}`,
        },
        {
          block: 3,
          label: mvd ? 'Quick Check-In (MVD)' : 'Evening Retention & Bridge',
          hours: b3Hrs,
          subject: errors.length > 0 ? 'Error Review' : activeSubjects[2] || activeSubjects[0],
          goal: errors[0]
            ? `Fix & active-recall mistake: ${errors[0]}`
            : pending[2] || 'Quick recall cards & tomorrow prep',
        },
      ];

      const md = [
        `# Calm 3-Block Plan (${mvd ? 'Low-Energy MVD · ' : ''}${totalHrs}h total)`,
        '',
        ...blocks.map(
          (b) => `## Block ${b.block}: ${b.label} (${b.hours}h)\n- **Focus:** ${b.subject}\n- **Target:** ${b.goal}`
        ),
        '',
        'Tip: Log each block inside Productive Registry and protect your break window.',
      ].join('\n');

      return okTool({ mode: mvd ? 'mvd' : 'standard', totalHours: totalHrs, blocks }, md);
    }

    case 'query_grill_bank': {
      const subject = typeof args.subject === 'string' ? args.subject.trim().toLowerCase() : '';
      const level = typeof args.level === 'string' ? args.level.trim().toLowerCase() : '';
      const keyword = typeof args.keyword === 'string' ? args.keyword.trim().toLowerCase() : '';
      const limit = clampNum(args.limit, 5, 1, 25);
      const hideAnswers = Boolean(args.hideAnswers);

      const matches = GRILL_BANK.filter((q) => {
        if (subject && !q.subject.toLowerCase().includes(subject)) return false;
        if (level && !q.level.toLowerCase().includes(level)) return false;
        if (
          keyword &&
          !`${q.chapter} ${q.question} ${q.answer}`.toLowerCase().includes(keyword)
        ) {
          return false;
        }
        return true;
      }).slice(0, limit);

      const cards = matches.map((q) =>
        hideAnswers
          ? {
              id: q.id,
              subject: q.subject,
              chapter: q.chapter,
              level: q.level,
              question: q.question,
              formulaCue: q.formulaCue,
            }
          : q
      );
      return okTool({ count: cards.length, totalBankSize: GRILL_BANK.length, cards });
    }

    case 'generate_recall_cards': {
      const notes = typeof args.notes === 'string' ? args.notes.trim() : '';
      if (notes.length < 20) {
        return errTool('Please provide at least 20 characters of notes to generate flashcards.');
      }
      const subject = typeof args.subject === 'string' && args.subject.trim() ? args.subject.trim() : 'General';
      const cards = generateCardsFromText(notes, subject, args.maxCards);
      return okTool({ count: cards.length, cards });
    }

    case 'parse_youtube_link': {
      const parsed = parseYouTubeUrl(args.url);
      if (!parsed.isValid) {
        return errTool('Unrecognized YouTube URL or video ID. Supply a watch, youtu.be, Shorts, live, playlist URL, or 11-char ID.');
      }
      const timestamps = args.notes ? extractTimestamps(args.notes) : [];
      return okTool({ ...parsed, timestamps });
    }

    case 'analyze_workspace_snapshot': {
      const snap = args.snapshot;
      if (!snap || typeof snap !== 'object') {
        return errTool('Please provide a valid JSON backup object in `snapshot`.');
      }
      const chapters = Array.isArray(snap.chapters) ? snap.chapters : [];
      const errors = Array.isArray(snap.errorLog) ? snap.errorLog : [];
      const tests = Array.isArray(snap.tests) ? snap.tests : [];
      const yt = Array.isArray(snap.youtubeSources) ? snap.youtubeSources : [];
      const done = chapters.filter((c) => c?.status === 'Done').length;
      const priority = chapters
        .filter((c) => c?.status === 'Priority Pending' || c?.highRoi)
        .filter((c) => c?.status !== 'Done')
        .slice(0, 5)
        .map((c) => `${c.subject || 'General'}: ${c.title || 'Untitled'}`);
      const openErrors = errors
        .filter((e) => e?.status === 'Revisit')
        .slice(0, 5)
        .map((e) => `${e.subject || 'General'} · ${e.chapter || ''} — ${e.summary || ''}`.trim());
      const upcomingTests = tests
        .filter((t) => t?.status === 'Upcoming')
        .slice(0, 3)
        .map((t) => `${t.title || 'Test'} (${t.scheduledDate || 'unscheduled'})`);

      const payload = {
        appName: snap.settings?.workspace?.appName || 'Productive Registry',
        profile: snap.settings?.workspace?.profileTag || 'Custom',
        chaptersTotal: chapters.length,
        chaptersDone: done,
        completionPct: chapters.length > 0 ? Math.round((done / chapters.length) * 100) : 0,
        openErrorsCount: errors.filter((e) => e?.status === 'Revisit').length,
        youtubeSavedCount: yt.length,
        priorityPending: priority,
        openErrorsSample: openErrors,
        upcomingTests,
        recommendedNextAction: openErrors[0]
          ? `Review open error first: ${openErrors[0]}`
          : priority[0]
            ? `Start Block 1 on high-priority topic: ${priority[0]}`
            : 'Add your top 3 priorities in Syllabus & Roadmap and start a focused block.',
      };
      return okTool(payload);
    }

    default:
      return null;
  }
}

function readResource(uri, publicBaseUrl) {
  switch (uri) {
    case 'productive-registry://guide':
      return {
        contents: [
          {
            uri,
            mimeType: 'text/markdown',
            text: APP_GUIDE_MD.replaceAll(DEFAULT_PUBLIC_URL, publicBaseUrl),
          },
        ],
      };
    case 'productive-registry://profiles':
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(STARTER_PROFILES, null, 2),
          },
        ],
      };
    case 'productive-registry://themes':
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(THEMES, null, 2),
          },
        ],
      };
    case 'productive-registry://grill-bank':
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(GRILL_BANK, null, 2),
          },
        ],
      };
    default:
      return null;
  }
}

function getPromptResult(name, args = {}) {
  if (name === 'daily_briefing') {
    const subjects = args.subjects || 'my active subjects';
    const focusHours = args.focusHours || '6';
    const pendingTopics = args.pendingTopics || 'my highest-priority pending topics';
    return {
      description: 'Calm 3-block daily briefing grounded in Productive Registry.',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Use the \`plan_3block_day\` tool with subjects (${subjects}), focusHours=${focusHours}, and pendingTopics (${pendingTopics}), then give me a calm, encouraging 3-block plan plus 1 quick win to start within 5 minutes.`,
          },
        },
      ],
    };
  }
  if (name === 'quiz_me_round') {
    const subject = args.subject || '';
    const level = args.level || '';
    const count = args.count || '5';
    return {
      description: 'Interactive oral Grill Me active-recall session.',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Call \`query_grill_bank\` with subject="${subject}", level="${level}", limit=${count}, hideAnswers=true. Ask me ONE question at a time, wait for my answer, then reveal the exact rule and score me.`,
          },
        },
      ],
    };
  }
  return null;
}

function jsonRpcError(id, code, message, data) {
  return {
    jsonrpc: '2.0',
    id: id ?? null,
    error: data !== undefined ? { code, message, data } : { code, message },
  };
}

function handleSingleMessage(msg, reqHeaders, publicBaseUrl) {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return { isNotification: false, body: jsonRpcError(msg?.id, -32600, 'Invalid JSON-RPC 2.0 request.') };
  }

  const hasId = Object.prototype.hasOwnProperty.call(msg, 'id') && msg.id !== undefined;
  const { id, method, params } = msg;

  // Notifications carry no id and expect 202 Accepted with no body
  if (!hasId || method.startsWith('notifications/')) {
    return { isNotification: true, body: null };
  }

  switch (method) {
    case 'initialize': {
      const requested = typeof params?.protocolVersion === 'string' ? params.protocolVersion : '';
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(requested)
        ? requested
        : DEFAULT_PROTOCOL_VERSION;
      const sessionId = reqHeaders['mcp-session-id'] || crypto.randomUUID();
      return {
        isNotification: false,
        sessionId: String(sessionId),
        protocolVersion,
        body: {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion,
            capabilities: {
              tools: { listChanged: false },
              resources: { listChanged: false, subscribe: false },
              prompts: { listChanged: false },
            },
            serverInfo: MCP_SERVER_INFO,
            instructions:
              'Productive Registry MCP exposes study-planning, 24-hour budgeting, Grill Me active-recall flashcards, YouTube focus link parsing, and workspace backup analysis tools. Personal browser logs live in localStorage unless passed via analyze_workspace_snapshot.',
          },
        },
      };
    }

    case 'ping':
      return { isNotification: false, body: { jsonrpc: '2.0', id, result: {} } };

    case 'tools/list':
      return { isNotification: false, body: { jsonrpc: '2.0', id, result: { tools: TOOLS } } };

    case 'tools/call': {
      const toolName = params?.name;
      if (typeof toolName !== 'string' || !toolName) {
        return { isNotification: false, body: jsonRpcError(id, -32602, 'Missing required parameter: name') };
      }
      const res = executeTool(toolName, params?.arguments, publicBaseUrl);
      if (!res) {
        return { isNotification: false, body: jsonRpcError(id, -32601, `Unknown tool: ${toolName}`) };
      }
      return { isNotification: false, body: { jsonrpc: '2.0', id, result: res } };
    }

    case 'resources/list':
      return { isNotification: false, body: { jsonrpc: '2.0', id, result: { resources: RESOURCES } } };

    case 'resources/read': {
      const uri = params?.uri;
      if (typeof uri !== 'string' || !uri) {
        return { isNotification: false, body: jsonRpcError(id, -32602, 'Missing required parameter: uri') };
      }
      const res = readResource(uri, publicBaseUrl);
      if (!res) {
        return { isNotification: false, body: jsonRpcError(id, -32002, `Resource not found: ${uri}`) };
      }
      return { isNotification: false, body: { jsonrpc: '2.0', id, result: res } };
    }

    case 'prompts/list':
      return { isNotification: false, body: { jsonrpc: '2.0', id, result: { prompts: PROMPTS } } };

    case 'prompts/get': {
      const promptName = params?.name;
      if (typeof promptName !== 'string' || !promptName) {
        return { isNotification: false, body: jsonRpcError(id, -32602, 'Missing required parameter: name') };
      }
      const res = getPromptResult(promptName, params?.arguments);
      if (!res) {
        return { isNotification: false, body: jsonRpcError(id, -32602, `Unknown prompt: ${promptName}`) };
      }
      return { isNotification: false, body: { jsonrpc: '2.0', id, result: res } };
    }

    default:
      return { isNotification: false, body: jsonRpcError(id, -32601, `Method not found: ${method}`) };
  }
}

function getPublicBaseUrl(req) {
  const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
  const host = req.get('x-forwarded-host') || req.get('host');
  if (!host) return DEFAULT_PUBLIC_URL;
  return `${proto.split(',')[0].trim()}://${host.split(',')[0].trim()}`;
}

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version, Authorization'
  );
  res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id, MCP-Protocol-Version');
}

export function mountMcpRoutes(app) {
  const jsonParser = express.json({ limit: '1mb' });

  app.options('/mcp', (_req, res) => {
    setCorsHeaders(res);
    res.status(204).end();
  });

  app.options('/.well-known/mcp.json', (_req, res) => {
    setCorsHeaders(res);
    res.status(204).end();
  });

  app.get('/.well-known/mcp.json', (req, res) => {
    setCorsHeaders(res);
    const base = getPublicBaseUrl(req);
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({
      schemaVersion: '1.0',
      name: MCP_SERVER_INFO.name,
      title: MCP_SERVER_INFO.title,
      version: MCP_SERVER_INFO.version,
      description:
        'Remote Streamable HTTP MCP server for Productive Registry — 3-block planning, 24h budgeting, Grill Me recall bank, flashcard extraction, YouTube focus parsing, and workspace backup analysis.',
      endpoint: `${base}/mcp`,
      transport: 'streamable-http',
      authentication: 'none',
      protocolVersions: Array.from(SUPPORTED_PROTOCOL_VERSIONS),
      capabilities: {
        tools: TOOLS.length,
        resources: RESOURCES.length,
        prompts: PROMPTS.length,
      },
    });
  });

  app.get('/mcp', (req, res) => {
    setCorsHeaders(res);
    const accept = String(req.get('accept') || '').toLowerCase();
    // MCP Streamable HTTP spec: return 405 when a client asks for standalone SSE streams not offered
    if (accept === 'text/event-stream' || (accept.includes('text/event-stream') && !accept.includes('application/json') && !accept.includes('text/html') && !accept.includes('*/*'))) {
      res.setHeader('Allow', 'POST, DELETE, OPTIONS');
      res.status(405).json({ error: 'Standalone SSE stream not supported; send JSON-RPC requests via POST /mcp.' });
      return;
    }
    const base = getPublicBaseUrl(req);
    res.json({
      server: MCP_SERVER_INFO,
      status: 'online',
      transport: 'streamable-http',
      endpoint: `${base}/mcp`,
      discovery: `${base}/.well-known/mcp.json`,
      protocolVersions: Array.from(SUPPORTED_PROTOCOL_VERSIONS),
      authentication: 'none (read-only stateless tools)',
      tools: TOOLS.map((t) => ({ name: t.name, title: t.title, description: t.description })),
      resources: RESOURCES.map((r) => ({ uri: r.uri, name: r.name })),
      prompts: PROMPTS.map((p) => ({ name: p.name, description: p.description })),
      clientConfigExample: {
        mcpServers: {
          'productive-registry': {
            url: `${base}/mcp`,
          },
        },
      },
      note: 'Connect this URL in any Streamable HTTP MCP client (Google AI Edge Gallery, Claude, Cursor, Antigravity). Personal browser data remains local in your browser unless exported and passed to analyze_workspace_snapshot.',
    });
  });

  app.delete('/mcp', (_req, res) => {
    setCorsHeaders(res);
    res.status(204).end();
  });

  app.post(
    '/mcp',
    (req, res, next) => {
      setCorsHeaders(res);
      if (req.body && typeof req.body === 'object') {
        next();
        return;
      }
      jsonParser(req, res, (err) => {
        if (err) {
          res.status(400).json(jsonRpcError(null, -32700, 'Parse error: invalid JSON body.'));
          return;
        }
        next();
      });
    },
    (req, res) => {
      const base = getPublicBaseUrl(req);
      const body = req.body;

      if (Array.isArray(body)) {
        if (body.length === 0) {
          res.status(400).json(jsonRpcError(null, -32600, 'Invalid Request: empty batch.'));
          return;
        }
        const responses = [];
        for (const item of body) {
          const out = handleSingleMessage(item, req.headers, base);
          if (out.sessionId) res.setHeader('Mcp-Session-Id', out.sessionId);
          if (out.protocolVersion) res.setHeader('MCP-Protocol-Version', out.protocolVersion);
          if (!out.isNotification) responses.push(out.body);
        }
        if (responses.length === 0) {
          res.status(202).end();
          return;
        }
        res.status(200).json(responses);
        return;
      }

      const out = handleSingleMessage(body, req.headers, base);
      if (out.sessionId) res.setHeader('Mcp-Session-Id', out.sessionId);
      if (out.protocolVersion) res.setHeader('MCP-Protocol-Version', out.protocolVersion);
      if (out.isNotification) {
        res.status(202).end();
        return;
      }
      res.status(200).json(out.body);
    }
  );
}
