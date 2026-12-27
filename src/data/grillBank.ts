import { Subject } from '../types/study';

export type CardAccent = 'primary' | 'boards' | 'jee' | 'alert';

export interface GrillQuestion {
  id: string;
  subject: Subject;
  chapter: string;
  level: string;
  question: string;
  answer: string;
  formulaCue?: string;
  isCustom?: boolean;
}

export const BUILTIN_GRILL_BANK: GrillQuestion[] = [
  // Chemistry — Class 11 Bridge & Class 12
  {
    id: 'gq-chem-goc-1',
    subject: 'Chemistry',
    chapter: 'General Organic Chemistry (GOC)',
    level: 'JEE Main',
    question: 'Compare the stability order of 3°, 2°, and 1° carbocations and state the primary electronic effect responsible.',
    answer: '3° > 2° > 1° > CH₃⁺. Driven primarily by hyperconjugation (number of α-H atoms: 9, 6, 3, 0) reinforced by +I inductive effect.',
    formulaCue: 'Stability ∝ α-H count (hyperconjugation) & resonance',
  },
  {
    id: 'gq-chem-goc-2',
    subject: 'Chemistry',
    chapter: 'General Organic Chemistry (GOC)',
    level: 'Board',
    question: 'Why is phenol more acidic than ethanol even though both contain an –OH group?',
    answer: 'Phenoxide ion is resonance-stabilized with negative charge delocalized over the benzene ring, whereas ethoxide ion has localized negative charge destabilized by the +I effect of the ethyl group.',
  },
  {
    id: 'gq-chem-iso-1',
    subject: 'Chemistry',
    chapter: 'Isomerism',
    level: 'JEE Main',
    question: 'State the two necessary conditions for a molecule to show optical isomerism (chirality).',
    answer: '1) The molecule must lack a Plane of Symmetry (POS) and Center of Symmetry (COS). 2) It must be non-superimposable on its mirror image.',
  },
  {
    id: 'gq-chem-hc-1',
    subject: 'Chemistry',
    chapter: 'Hydrocarbons',
    level: 'Board',
    question: 'State Markovnikov’s rule and mention when the anti-Markovnikov (peroxide/Kharasch) effect applies.',
    answer: 'In addition of HX to an unsymmetrical alkene, the negative part attaches to the carbon with fewer hydrogen atoms. Anti-Markovnikov addition occurs specifically with HBr in the presence of organic peroxide via a free-radical mechanism.',
  },
  {
    id: 'gq-chem-sol-1',
    subject: 'Chemistry',
    chapter: 'Solutions',
    level: 'Board',
    question: 'Write Raoult’s law for a solution of volatile liquids and define an ideal solution.',
    answer: 'Partial vapor pressure of each component is directly proportional to its mole fraction: p₁ = p₁° x₁. An ideal solution obeys Raoult’s law over all concentrations with ΔH_mix = 0 and ΔV_mix = 0.',
    formulaCue: 'p_total = p₁° x₁ + p₂° x₂',
  },
  {
    id: 'gq-chem-ech-1',
    subject: 'Chemistry',
    chapter: 'Electrochemistry',
    level: 'JEE Main',
    question: 'Write the Nernst equation at 298 K and explain what happens to E_cell at equilibrium.',
    answer: 'At 298 K, E_cell = E°_cell − (0.0591 / n) log₁₀ Q. At equilibrium, E_cell = 0 and Q = K_c, so E°_cell = (0.0591 / n) log₁₀ K_c.',
    formulaCue: 'E_cell = E°_cell − (0.0591 / n) log₁₀ Q',
  },
  {
    id: 'gq-chem-kin-1',
    subject: 'Chemistry',
    chapter: 'Chemical Kinetics',
    level: 'Board',
    question: 'How does the half-life of a first-order reaction depend on initial concentration [R]₀?',
    answer: 'It is completely independent of initial concentration [R]₀. For a zero-order reaction, t₁/₂ is directly proportional to [R]₀.',
    formulaCue: 'First-order: t₁/₂ = 0.693 / k',
  },
  {
    id: 'gq-chem-bond-1',
    subject: 'Chemistry',
    chapter: 'Chemical Bonding',
    level: 'JEE Main',
    question: 'Predict the hybridization, geometry, and bond angle distortion in NH₃ vs H₂O.',
    answer: 'Both are sp³ hybridized (tetrahedral electron geometry). NH₃ has 1 lone pair (trigonal pyramidal, ~107°). H₂O has 2 lone pairs (bent/V-shaped, ~104.5°) due to stronger lp–lp repulsion.',
  },

  // Physics — Class 11 Bridge, High-ROI Backlog & Class 12
  {
    id: 'gq-phy-nlm-1',
    subject: 'Physics',
    chapter: 'Laws of Motion (NLM)',
    level: 'JEE Main',
    question: 'When analyzing a block in a non-inertial frame (e.g. accelerating elevator), how do you apply a pseudo force?',
    answer: 'Apply F_pseudo = −m · a_frame opposite to the frame’s acceleration on the object’s free-body diagram, then apply Newton’s 2nd law normally.',
    formulaCue: 'F_pseudo = −m · a_frame',
  },
  {
    id: 'gq-phy-wep-1',
    subject: 'Physics',
    chapter: 'Work, Power & Energy',
    level: 'JEE Main',
    question: 'State the Work-Energy Theorem and when you can use it even in the presence of friction.',
    answer: 'Net work done by ALL forces (conservative, non-conservative, and external) equals change in kinetic energy: W_net = ΔK. It always holds, including when friction acts.',
    formulaCue: 'W_c + W_nc + W_ext = K_f − K_i',
  },
  {
    id: 'gq-phy-thermo-1',
    subject: 'Physics',
    chapter: 'Thermodynamics & KTG',
    level: 'JEE Main',
    question: 'State the First Law of Thermodynamics with physics sign convention and evaluate ΔU for an isothermal ideal gas process.',
    answer: 'ΔQ = ΔU + ΔW (heat supplied = internal energy rise + work done BY the gas). For an isothermal process of an ideal gas, ΔT = 0 so ΔU = 0 and ΔQ = ΔW.',
    formulaCue: 'ΔQ = ΔU + ΔW,  U = (f/2) nRT',
  },
  {
    id: 'gq-phy-grav-1',
    subject: 'Physics',
    chapter: 'Gravitation',
    level: 'JEE Main',
    question: 'How is escape velocity related to orbital velocity near Earth’s surface?',
    answer: 'Escape velocity v_e = √(2GM/R) = √2 · v_o, where v_o = √(GM/R) ≈ 7.9 km/s and v_e ≈ 11.2 km/s.',
    formulaCue: 'v_e = √2 · v_o',
  },
  {
    id: 'gq-phy-kin-1',
    subject: 'Physics',
    chapter: 'Kinematics',
    level: 'JEE Main',
    question: 'In projectile motion on level ground, at what angle is horizontal range maximum, and which two angles share equal range?',
    answer: 'Range is maximum at θ = 45° (R_max = u²/g). Complementary angles θ and (90° − θ) give the same horizontal range.',
    formulaCue: 'R = (u² sin 2θ) / g',
  },
  {
    id: 'gq-phy-shm-1',
    subject: 'Physics',
    chapter: 'Simple Harmonic Motion (SHM)',
    level: 'JEE Main',
    question: 'At which position in SHM is speed maximum, and at which position is acceleration magnitude maximum?',
    answer: 'Speed is maximum at the mean position (x = 0, v_max = Aω). Acceleration magnitude is maximum at extreme positions (x = ±A, a_max = Aω²).',
    formulaCue: 'a = −ω² x,  v = ω√(A² − x²)',
  },
  {
    id: 'gq-phy-elec-1',
    subject: 'Physics',
    chapter: 'Electrostatics & Capacitance',
    level: 'Board',
    question: 'State Gauss’s Law and explain why electric field inside a hollow uniformly charged spherical shell is zero.',
    answer: 'Total electric flux through a closed surface equals q_enclosed / ε₀. For a spherical Gaussian surface inside the hollow shell (r < R), q_enclosed = 0, so by spherical symmetry E = 0.',
    formulaCue: '∮ E · dA = q_in / ε₀',
  },
  {
    id: 'gq-phy-curr-1',
    subject: 'Physics',
    chapter: 'Current Electricity',
    level: 'Board',
    question: 'Write the relation between drift velocity and electric current, and explain how resistivity of a conductor changes with temperature.',
    answer: 'I = n e A v_d. As temperature rises, collision frequency increases so relaxation time τ decreases, increasing resistivity ρ = m / (n e² τ) for metals.',
    formulaCue: 'I = n e A v_d,  ρ = m / (n e² τ)',
  },
  {
    id: 'gq-phy-mag-1',
    subject: 'Physics',
    chapter: 'Moving Charges & Magnetism',
    level: 'Board',
    question: 'When a charged particle enters a uniform magnetic field perpendicularly, why does its speed stay constant?',
    answer: 'Magnetic force F = q(v × B) is always perpendicular to velocity v, so work done F · v = 0. It changes only direction, producing circular motion of radius r = mv / (qB).',
    formulaCue: 'r = mv / (qB),  T = 2πm / (qB)',
  },

  // Mathematics — Class 11 Bridge & Class 12
  {
    id: 'gq-math-trig-1',
    subject: 'Mathematics',
    chapter: 'Trigonometry',
    level: 'JEE Main',
    question: 'Write the three standard identities for cos 2x.',
    answer: 'cos 2x = cos²x − sin²x = 2cos²x − 1 = 1 − 2sin²x = (1 − tan²x) / (1 + tan²x).',
    formulaCue: '1 + cos 2x = 2cos²x,  1 − cos 2x = 2sin²x',
  },
  {
    id: 'gq-math-srf-1',
    subject: 'Mathematics',
    chapter: 'Sets, Relations & Functions',
    level: 'Board',
    question: 'What three properties must a relation R on set A satisfy to be an equivalence relation?',
    answer: '1) Reflexive: (a, a) ∈ R for all a ∈ A. 2) Symmetric: (a, b) ∈ R ⇒ (b, a) ∈ R. 3) Transitive: (a, b) and (b, c) ∈ R ⇒ (a, c) ∈ R.',
  },
  {
    id: 'gq-math-lim-1',
    subject: 'Mathematics',
    chapter: 'Limits & Derivatives',
    level: 'JEE Main',
    question: 'State the three key standard limits as x → 0 involving sin x, (eˣ − 1), and ln(1 + x).',
    answer: 'lim (sin x)/x = 1, lim (eˣ − 1)/x = 1, and lim ln(1 + x)/x = 1 (all as x → 0, x in radians).',
    formulaCue: 'lim_{x→0} (1 − cos x)/x² = 1/2',
  },
  {
    id: 'gq-math-mat-1',
    subject: 'Mathematics',
    chapter: 'Matrices & Determinants',
    level: 'Board',
    question: 'When does a square matrix A have an inverse, and what is the formula for A⁻¹?',
    answer: 'A is invertible iff it is non-singular (det(A) ≠ 0). Then A⁻¹ = adj(A) / |A|.',
    formulaCue: 'A · adj(A) = |A| · I,  |adj(A)| = |A|^{n−1}',
  },
  {
    id: 'gq-math-cont-1',
    subject: 'Mathematics',
    chapter: 'Continuity & Differentiability',
    level: 'Board',
    question: 'Does differentiability at a point imply continuity? What about the converse?',
    answer: 'Yes: every differentiable function is continuous. Converse is FALSE (counterexample: f(x) = |x| is continuous at x = 0 but not differentiable due to sharp corner).',
  },
  {
    id: 'gq-math-int-1',
    subject: 'Mathematics',
    chapter: 'Integrals',
    level: 'JEE Main',
    question: 'State King’s Property for definite integrals from a to b.',
    answer: '∫_a^b f(x) dx = ∫_a^b f(a + b − x) dx. Adding original and transformed integrals frequently cancels variables and gives constant integrands.',
    formulaCue: '∫_0^a f(x) dx = ∫_0^a f(a − x) dx',
  },

  // English & PE
  {
    id: 'gq-eng-1',
    subject: 'English',
    chapter: 'Flamingo, Vistas & Writing Skills',
    level: 'Board',
    question: 'What are the essential structural components of a formal CBSE Class 12 Notice?',
    answer: 'Enclosed in a box: Name of issuing authority, word “NOTICE” centered, date (left), concise heading, crisp body (Who/What/When/Where/Whom to contact, ~50 words), signature, name & designation.',
  },
  {
    id: 'gq-pe-1',
    subject: 'Physical Education',
    chapter: 'Planning in Sports & Core Units',
    level: 'Board',
    question: 'For a knock-out tournament with N = 13 teams, calculate total matches, number of byes, and teams in the upper/lower half.',
    answer: 'Total matches = N − 1 = 12. Next power of 2 is 16, so total byes = 16 − 13 = 3. Upper half = (N + 1)/2 = 7 teams; lower half = (N − 1)/2 = 6 teams.',
    formulaCue: 'Matches = N − 1,  Byes = 2ᵏ − N',
  },
];
