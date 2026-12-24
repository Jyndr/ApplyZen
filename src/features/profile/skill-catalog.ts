// Maintained local catalog. Extend deliberately; aliases never imply experience.
export const skillGroups: Record<string, string[]> = {
  'Programming languages': [
    'Python',
    'JavaScript',
    'TypeScript',
    'Java',
    'C',
    'C++',
    'C#',
    'Go',
    'Rust',
    'SQL',
    'Kotlin',
    'Swift',
    'PHP',
    'Ruby',
    'R',
    'Dart'
  ],
  Frontend: [
    'React',
    'React Native',
    'Angular',
    'Vue',
    'Next.js',
    'HTML',
    'CSS',
    'Tailwind CSS',
    'Bootstrap',
    'Redux',
    'Flutter'
  ],
  Backend: ['Node.js', 'Express', 'Django', 'Flask', 'FastAPI', 'Spring Boot', '.NET', 'GraphQL', 'REST APIs'],
  Databases: ['MongoDB', 'PostgreSQL', 'MySQL', 'SQLite', 'Redis', 'Elasticsearch', 'Firebase'],
  'Cloud and DevOps': [
    'AWS',
    'Azure',
    'Google Cloud',
    'Docker',
    'Kubernetes',
    'Terraform',
    'Linux',
    'CI/CD',
    'GitHub Actions'
  ],
  'AI and machine learning': [
    'PyTorch',
    'TensorFlow',
    'scikit-learn',
    'Pandas',
    'NumPy',
    'Machine Learning',
    'Deep Learning',
    'NLP',
    'Computer Vision'
  ],
  'Developer tools': [
    'Git',
    'GitHub',
    'GitLab',
    'VS Code',
    'Postman',
    'Figma',
    'Jest',
    'Vitest',
    'Playwright',
    'Selenium'
  ],
  'Core computer science': [
    'Data Structures',
    'Algorithms',
    'Object-Oriented Programming',
    'Operating Systems',
    'Computer Networks',
    'Database Management',
    'System Design'
  ],
  'Other skills': ['Technical Writing', 'Communication', 'Leadership', 'Agile', 'Scrum']
};
const aliases: Record<string, string> = {
  reactjs: 'React',
  'react.js': 'React',
  nodejs: 'Node.js',
  'node js': 'Node.js',
  nextjs: 'Next.js',
  'vue.js': 'Vue',
  postgres: 'PostgreSQL',
  'mongo db': 'MongoDB',
  js: 'JavaScript',
  ts: 'TypeScript',
  py: 'Python',
  sklearn: 'scikit-learn',
  oop: 'Object-Oriented Programming',
  dsa: 'Data Structures',
  html5: 'HTML',
  css3: 'CSS'
};
export const skills = Object.values(skillGroups).flat();
export function canonicalSkill(s: string) {
  const v = s.trim();
  return aliases[v.toLowerCase()] || skills.find((k) => k.toLowerCase() === v.toLowerCase()) || v;
}
export function unique(values: string[]) {
  return [...new Map(values.filter((s) => s.trim()).map((s) => [s.trim().toLowerCase(), s.trim()])).values()];
}
export function skillSuggestions(q: string) {
  return skills.filter(
    (s) =>
      s.toLowerCase().includes(q.toLowerCase()) ||
      Object.entries(aliases).some(([a, v]) => v === s && a.startsWith(q.toLowerCase()))
  );
}
export function extractSkills(text: string) {
  text = text.replace(/\b(?:GitHub|Repository|Live demo)\s+(?=https?:\/\/)/gi, '');
  text = text.replace(/https?:\/\/[^\s]+/g, '');
  return unique(
    [...skills, ...Object.keys(aliases)]
      .filter((s) =>
        new RegExp('(^|[^a-z0-9])' + s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=$|[^a-z0-9+#])', 'i').test(
          text
        )
      )
      .map(canonicalSkill)
  );
}
export const roles = [
  'Software Engineer',
  'Frontend Developer',
  'Backend Developer',
  'Full Stack Developer',
  'Data Analyst',
  'Data Scientist',
  'ML Engineer',
  'DevOps Engineer',
  'QA Engineer',
  'Product Designer',
  'Product Manager',
  'Research Intern'
];
// Explicit lists preserve unfamiliar technologies without inventing catalog matches,
// while rejecting achievement bullets, headings and prose sentences.
const NON_SKILL_RE =
  /https?:|\b(?:winner|finalist|regionalist|representing|rating|leetcode|codeforces|codechef|hackerrank|hackathon|contest|olympiad|onsite|awarded|achieved|certified|scholarship|cgpa|gpa|university|college|institute|school|b\.?tech|m\.?tech|built|developed|implemented|created|designed|managed|worked|knight|pupil|specialist|grandmaster|candidate master|rank(?:ed)?|placed|secured|selected|participated)\b|\b(?:19|20)\d{2}\b|\d{3,4}\+/i;
const PROSE_START_RE =
  /^(?:representing|built|developed|implemented|created|designed|achieved|awarded|ranked|placed|secured|selected|participated|leading|managing|working|assisted|contributed|maintained|optimized|deployed|using|including|with)\s+/i;
const HEADING_LIKE_RE = /^[A-Z0-9][A-Z0-9 &/+,.–—-]{8,}$/;
const SKILL_LABEL_RE = /^[A-Za-z][A-Za-z0-9 &/+-]{1,32}:\s+/;
export function explicitSkills(text: string) {
  const out: string[] = [];
  for (const rawLine of text.split(/\n/)) {
    const line = rawLine.replace(/^\s*[•*▪◦●‣–—-]\s*/, '').trim();
    if (!line || /^https?:\/\//i.test(line)) continue;
    if (HEADING_LIKE_RE.test(line) && !/[,;|]/.test(line) && line.split(/\s+/).length >= 2) continue;
    if (NON_SKILL_RE.test(line) && !SKILL_LABEL_RE.test(line)) continue;
    const body = line.replace(SKILL_LABEL_RE, '');
    for (const rawItem of body.split(/[,;|•▪◦●‣]/)) {
      const trimmed = rawItem
        .trim()
        .replace(/^[–—-]\s*/, '')
        .trim();
      if (!trimmed || trimmed.length >= 48 || trimmed.endsWith('.') || /[:()]/.test(trimmed)) continue;
      if (trimmed.split(/\s+/).length > 5) continue;
      if (NON_SKILL_RE.test(trimmed) || PROSE_START_RE.test(trimmed)) continue;
      if (HEADING_LIKE_RE.test(trimmed) && trimmed.split(/\s+/).length >= 2) continue;
      out.push(canonicalSkill(trimmed));
    }
  }
  return unique(out);
}
