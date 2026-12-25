import { emptyState } from '../src/features/profile/candidate-model';

export function candidateA() {
  const state = emptyState();
  const k = state.knowledge!;
  k.education = [
    {
      degree: 'B.Tech',
      specialization: 'Computer Science & Engineering',
      institution: 'Jabalpur Engineering College',
      startYear: '2024',
      graduationYear: '2028'
    }
  ];
  k.skills = [
    'TypeScript',
    'React',
    'Node.js',
    'Express.js',
    'MongoDB',
    'Redis',
    'Kafka',
    'Docker',
    'JavaScript'
  ];
  k.projects = [
    {
      name: 'Cloud Video Storage Platform',
      description:
        'S3-like storage across three simulated zones with quorum-based writes. Reed–Solomon erasure coding for zone-failure recovery. Resumable parallel multipart uploads with SHA-256 chunk integrity verification. Presigned URLs and scoped API keys. Kafka and Redis for asynchronous video processing. Adaptive HLS streaming. Dockerized setup. React/TypeScript client.'
    }
  ];
  k.provenance = {
    skills: { origin: 'user-reviewed' },
    'projects.0': { origin: 'user-reviewed' },
    'education.0': { origin: 'user-reviewed' }
  };
  return state;
}

export const app = { identity: 'isolated-application', session: 'step-1' };
export const missing = { status: 'missing', value: '', decision: 'abstain' } as const;
export function field(
  originalText: string,
  id = 'field'
): import('../src/core/questions/question-model').UniversalQuestion {
  return {
    id,
    originalText,
    questionType: 'textarea',
    limits: {},
    options: [],
    answerState: 'empty',
    certainty: 'clear',
    order: 0,
    normalizedText: originalText.toLowerCase(),
    required: 'unknown',
    instructions: '',
    sectionContext: '',
    validation: {},
    hasControl: true,
    frameId: 0,
    frameUrl: 'https://example.test',
    documentId: 'fixture',
    strategies: ['explicit-association'],
    evidence: [],
    autofillStatus: 'supported'
  };
}

export function response(questionId: string, proposedAnswer: string, supportingEvidenceIds: string[]) {
  return {
    questionId,
    proposedAnswer,
    supportingEvidenceIds,
    unsupportedClaims: [],
    uncertainClaims: [],
    clarificationRequired: !proposedAnswer,
    interpretation: {
      intent: 'answer',
      requiredInformation: [],
      jobDependent: false,
      expectedFormat: 'text',
      constraints: []
    }
  };
}

const project = ['projects.0'];
const fit =
  'I bring a background in distributed storage. My Cloud Video Storage Platform uses quorum-based writes across three simulated zones. I could apply that approach to fault-tolerant services.';
const challenge =
  'The storage challenge was recovery after a zone failure. The platform uses Reed–Solomon erasure coding to recover data.';
const backend =
  'My skills include Node.js, Express.js and MongoDB. The project uses Kafka and Redis for asynchronous video processing.';
const projectAnswer =
  'My Cloud Video Storage Platform uses quorum-based writes across three simulated zones and Reed–Solomon erasure coding for recovery.';
const general =
  'Attention Is All You Need explains how self-attention lets a Transformer relate tokens across a sequence.';
const link = 'https://arxiv.org/abs/1706.03762';
const long = [
  'My Cloud Video Storage Platform combines an S3-inspired storage design with a React and TypeScript client for uploading video.',
  'The storage layer spans three simulated zones and uses quorum-based writes to coordinate storage across those zones.',
  'For recovery after a zone failure, the design uses Reed–Solomon erasure coding to reconstruct missing data.',
  'The client supports resumable multipart uploads so that an interrupted upload can continue without starting the whole transfer again.',
  'Parallel uploads let separate parts of a video travel concurrently, while SHA-256 integrity checks verify individual chunks.',
  'For access control, the platform combines scoped API keys with presigned URLs for individual requests.',
  'Kafka and Redis support asynchronous video processing, separating that background work from the upload itself.',
  'Adaptive HLS streaming lets playback switch between video variants as network conditions change.',
  'The Dockerized setup packages the project for running the storage and video processing components together in a consistent local development environment.'
].join(' ');

export type Example = [string, string, string, string[], string?];
const variants = (id: string, questions: string[], answer: string, ids = project): Example[] =>
  questions.map((q) => [id, q, answer, ids]);
export const pages: Example[][] = [
  [
    ...variants(
      'SQ-01',
      [
        'Why should we hire you?',
        'Why are you a good fit?',
        'What value can you bring?',
        'Why are you suitable for this role?',
        'What makes you the right candidate?'
      ],
      fit
    ),
    ...variants(
      'SQ-02',
      [
        'Describe your strongest project',
        'What have you built?',
        'Tell us about a project you are proud of',
        'Describe a technical accomplishment'
      ],
      projectAnswer
    ),
    ...variants(
      'SQ-03',
      [
        'What server-side technologies do you know?',
        'Explain your backend experience',
        'Which backend tools have you used?'
      ],
      backend,
      [...project, 'skills.2', 'skills.3', 'skills.4']
    ),
    ...variants(
      'SQ-04',
      [
        'Describe a difficult technical challenge',
        'How have you solved a complex problem?',
        'Tell us about a technical obstacle.'
      ],
      challenge
    ),
    ...variants(
      'SQ-05',
      [
        'Why are you interested in this opportunity?',
        'What motivates you to join us?',
        'Why this organization?'
      ],
      'I could contribute to the video storage role through my background in distributed storage.',
      project
    ),
    ['SQ-06', 'WHY shoud we HIRE u', fit, project],
    [
      'SQ-07',
      'Describe a project and the storage challenge it addresses.',
      projectAnswer + ' ' + challenge,
      project
    ],
    [
      'SQ-08',
      'Consider the engineering work in your background. '.repeat(24) +
        'Describe your strongest project in one sentence, max 35 words.',
      projectAnswer,
      project
    ],
    ['SQ-09', 'Response', challenge, project, 'Explain a technical challenge and solution.']
  ],
  [
    ['AI-01', 'Why should we hire you?', fit, project],
    [
      'AI-02',
      'What makes you a good fit?',
      'My background in distributed storage would help me contribute to resilient backend systems.',
      project
    ],
    ['AI-03', 'Describe your strongest project', projectAnswer, project],
    ['AI-04', 'Explain a technical challenge and how it was solved.', challenge, project],
    [
      'AI-05',
      'What backend technologies do you know and how are they used?',
      backend,
      [...project, 'skills.2', 'skills.3', 'skills.4']
    ],
    ['AI-06', 'Have you worked with distributed systems?', projectAnswer, project],
    [
      'AI-07',
      'What are your strongest technical skills?',
      'I list Node.js and MongoDB among my skills. The project demonstrates React and TypeScript in its client.',
      [...project, 'skills.2', 'skills.4']
    ],
    [
      'AI-08',
      'What did you learn from a project?',
      'One lesson from this design is how erasure coding can support recovery after a zone failure.',
      project
    ],
    [
      'AI-09',
      'Explain your cloud storage implementation.',
      'The S3-inspired storage system spans three simulated zones and supports multipart uploads, presigned URLs and SHA-256 integrity checks.',
      project
    ],
    [
      'AI-10',
      'Describe your React experience.',
      'My project includes a type-safe React and TypeScript client.',
      project
    ],
    [
      'AI-11',
      'What databases do you know?',
      'My skills include MongoDB. The project uses Redis for asynchronous video processing.',
      [...project, 'skills.4']
    ],
    [
      'AI-12',
      'Describe your security implementation.',
      'The project uses scoped API keys, presigned URLs and SHA-256 integrity checks.',
      project
    ],
    [
      'AI-13',
      'Describe your background processing experience.',
      'Kafka and Redis support asynchronous video processing.',
      project
    ],
    [
      'AI-14',
      'How do you approach scalable systems?',
      'I would separate uploads from asynchronous video processing, as in the Kafka and Redis workflow in my project. The platform supports parallel multipart uploads.',
      project
    ],
    ['AI-15', 'What is your biggest technical achievement?', projectAnswer, project],
    ['EV-01', 'Which listed skill do you have in TypeScript?', 'TypeScript', ['skills.0']],
    ['EV-02', 'Describe your quorum-based writes.', projectAnswer, project],
    [
      'EV-12',
      'How does your project combine uploads and integrity checks?',
      'The platform pairs resumable multipart uploads with SHA-256 chunk verification.',
      project
    ],
    [
      'EV-16',
      'Explain resilience in your project.',
      'The storage design supports fault tolerance through erasure coding.',
      project
    ]
  ],
  [
    [
      'GK-01',
      'Share one research paper on LLMs that every AI engineer should read. Include a link and a short reason.',
      general + ' ' + link,
      []
    ],
    ['GK-02', 'Why does Attention Is All You Need matter to AI engineers?', general, []],
    [
      'GK-03',
      'Explain Transformers.',
      'Transformers use attention to combine information from different positions in a sequence.',
      []
    ],
    [
      'GK-04',
      'What are REST APIs and why are they used?',
      'REST APIs expose resources through a uniform interface and stateless requests, simplifying communication between services.',
      []
    ],
    ['GK-05', 'What is Kafka used for?', 'Kafka stores and distributes event streams to consumers.', []],
    [
      'GK-06',
      'Compare Redis and MongoDB.',
      'Redis supports in-memory data structures often used for caching. MongoDB stores documents and supports queries over their fields.',
      []
    ],
    [
      'GK-07',
      'Explain horizontal scaling with an example.',
      'Horizontal scaling adds instances, such as running more web servers behind a load balancer.',
      []
    ],
    [
      'GK-08',
      'What does Docker do?',
      'Docker packages and runs applications and their dependencies in containers.',
      []
    ],
    [
      'GK-09',
      'How does HTTP Live Streaming work?',
      'HLS uses playlists and media segments so players can adapt quality to bandwidth.',
      []
    ],
    [
      'GK-10',
      'What is Reed–Solomon erasure coding?',
      'Reed–Solomon coding adds redundant symbols so missing data can be reconstructed within the redundancy budget.',
      []
    ],
    [
      'EV-13',
      'What is a Transformer model?',
      'A Transformer uses attention to relate tokens in a sequence.',
      []
    ],
    ['AQ-05', 'LLM research paper URL', link, []],
    ['AQ-05', 'Reason for recommending the LLM research paper', general, []]
  ],
  [
    [
      'AQ-02',
      'Why should we hire you? Answer briefly.',
      'I bring a background in distributed storage.',
      project
    ],
    [
      'AQ-03',
      'Why do you want to work here?',
      'I could apply my experience with distributed storage to the video storage role.',
      project
    ],
    [
      'AQ-04',
      'What interests you about this company?',
      'I could contribute to video storage through my background in distributed systems.',
      project
    ],
    ['AQ-06', 'Describe your project in 150–200 words.', long, project],
    ['AQ-07', 'Describe your project in 250 characters.', projectAnswer, project],
    [
      'AQ-08',
      'Describe your project formally.',
      'The Cloud Video Storage Platform supports adaptive HLS streaming.',
      project
    ],
    [
      'AQ-08',
      'Describe your project conversationally.',
      'My project pairs a React client with resumable video uploads.',
      project
    ],
    [
      'AQ-08',
      'Describe your project concisely.',
      'The platform supports parallel multipart uploads.',
      project
    ],
    ['AQ-09', 'Explain your project client.', 'The client uses React and TypeScript.', project],
    ['AQ-09', 'Explain your project streaming.', 'Adaptive HLS supports video streaming.', project],
    ['AQ-09', 'Explain your project access control.', 'Access control uses scoped API keys.', project],
    ['AQ-09', 'Explain your project uploads.', 'Video uploads are resumable and parallel.', project],
    ['AQ-09', 'Explain your project storage.', projectAnswer, project],
    [
      'AQ-10',
      'Describe a project, technologies, challenge and result.',
      projectAnswer + ' The storage layer can recover data after a zone failure using erasure coding.',
      project
    ],
    [
      'AQ-11',
      'How did your project use Kafka?',
      'Kafka supports asynchronous video processing in the project.',
      project
    ],
    [
      'AQ-12',
      'Describe concurrency in your project.',
      'The platform supports concurrent multipart uploads.',
      project
    ]
  ],
  [
    'Do you have formal employment experience?',
    'Are you currently working somewhere?',
    'How soon can you join?',
    'Notice period',
    'Expected salary',
    'Are you willing to relocate?',
    'Do you have an AWS certification?',
    'Do you have professional employment experience?',
    'How many users did your project serve?',
    'Preferred work type',
    'Preferred location',
    'Preferred work arrangement',
    'Would you like to learn Python?',
    'Which LLM paper have you personally read?'
  ].map(
    (q, i) =>
      [
        [
          'EV-03',
          'EV-04',
          'EV-05',
          'EV-06',
          'EV-07',
          'EV-08',
          'EV-09',
          'EV-10',
          'EV-11',
          'EV-14',
          'EV-14',
          'EV-14',
          'SQ-10',
          'AQ-13'
        ][i],
        q,
        '',
        []
      ] as Example
  )
];
