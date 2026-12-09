import type { ReplayAxis, ReplayCapability } from "./replays";

export interface AxisTickView {
  label: string;
  ms: number;
  percent: number;
  align: "left" | "center" | "right";
}

export interface RawLineView {
  text: string;
  mappedTo?: string;
}

export interface SearchResultItem {
  title?: string;
  url: string;
  host: string;
  sameHost: boolean;
  snippet?: string;
  publishedAt?: string;
  score?: number;
  kind?: string;
}

export interface SearchRowView {
  id: string;
  label: string;
  durationLabel: string;
  avgSnippetChars: number;
  avgLabel: string;
  totalCount: number;
  items: SearchResultItem[];
}

export interface ReadSilhouette {
  id: string;
  label: string;
  durationLabel: string;
  words: number;
  chars: number;
  headings: number;
  images: number;
  statusCode?: number;
  heightPct: number;
  markdown: string;
}

export interface ExtractCitation {
  title?: string;
  url: string;
  host: string;
  excerpt?: string;
}

export interface ExtractFieldMeta {
  field: string;
  confidence?: string;
  reasoning?: string;
  citations: ExtractCitation[];
}

export interface ExtractRowView {
  field: string;
  cells: {
    providerId: string;
    value: string | null;
    literalNotSpecified: boolean;
    citation?: ExtractFieldMeta;
  }[];
}

export interface AnswerCitation {
  title?: string;
  url: string;
  host: string;
  excerpt?: string;
}

export interface AnswerCardView {
  id: string;
  label: string;
  optionsNote?: string;
  durationLabel: string;
  words: number;
  citationsCount: number;
  hasContinuation: boolean;
  costLabel: string;
  answer: string;
  citations: AnswerCitation[];
}

export interface ResearchReportView {
  id: string;
  label: string;
  optionsNote?: string;
  durationLabel: string;
  words: number;
  sourcesCount: number;
  pollsCount: number;
  costLabel: string;
  output: string;
  isJson: boolean;
  sources: { title?: string; url: string; host: string }[];
}

export interface ImageItemView {
  url: string;
  displayUrl: string;
  title?: string;
  description?: string;
  sourceUrl?: string;
  sourceHost?: string;
  width?: number;
  height?: number;
}

export interface ImageProviderView {
  id: string;
  label: string;
  durationLabel: string;
  costLabel: string;
  withDimensions: number;
  withSourceUrl: number;
  items: ImageItemView[];
}

export interface MapProviderView {
  id: string;
  label: string;
  optionsNote?: string;
  durationLabel: string;
  costLabel: string;
  urlsCount: number;
  withTitles: number;
  links: { url: string; title?: string; description?: string }[];
}

export interface ParseBlockView {
  type: string;
  text: string;
  page: number;
  wordCount: number;
  box?: { left: number; top: number; width: number; height: number };
}

export interface ParseProviderView {
  id: string;
  label: string;
  durationLabel: string;
  costLabel: string;
  blocks: number;
  wordBoxes: number;
  lineBoxes: number;
  pages: number;
  pollsCount: number;
  markdown: string;
  blocksSample: ParseBlockView[];
}

export interface DecideQuestionView {
  key: string;
  label: string;
  probability: number;
  pctLabel: string;
}

export interface DecideProviderView {
  id: string;
  label: string;
  optionsNote?: string;
  durationLabel: string;
  costLabel: string;
  citationsCount: number;
  webGrounded: boolean;
  questions: DecideQuestionView[];
  citations: { title?: string; url: string; host: string }[];
}

export interface RaceLaneView {
  id: string;
  label: string;
  optionsNote?: string;
  optionsIsCode?: boolean;
  ok: boolean;
  empty: boolean;
  errorCode?: string;
  errorStatus?: number;
  errorMessage?: string;
  durationMs: number;
  durationLabel: string;
  barPct: number;
  pollPcts: number[];
  pollsCount: number;
  outputLabel: string;
  costLabel: string;
  rawBytesLabel: string;
  rawPreview: string;
  rawLines: RawLineView[];
}

export interface CompareCapabilityView {
  capability: ReplayCapability;
  label: string;
  summary: string;
  recordedAtLabel: string;
  sdkVersion: string;
  defaultSpeed: 1 | 2 | 5;
  codeSnippet: string;
  inlineCall: string;
  requestSummary: string;
  supportedCount: number;
  okCount: number;
  errorCount: number;
  slowestMs: number;
  slowestLabel: string;
  hasPolls: boolean;
  axis: ReplayAxis;
  axisTicks: AxisTickView[];
  lanes: RaceLaneView[];
  okLanes: RaceLaneView[];
  errorLanes: RaceLaneView[];
  defaultSelectedId: string;
  defaultRawPair: [string, string?];
  docsHref: string;
  exampleProvider: { id: string; label: string };
  footerLines: string[];
  hasUnreportedCost: boolean;
  searchRows?: SearchRowView[];
  readSilhouettes?: ReadSilhouette[];
  extractRows?: ExtractRowView[];
  extractProviders?: { id: string; label: string; durationLabel: string }[];
  extractFirstCitedField?: string;
  answerCards?: AnswerCardView[];
  researchReports?: ResearchReportView[];
  imageProviders?: ImageProviderView[];
  mapProviders?: MapProviderView[];
  parseProviders?: ParseProviderView[];
  decideProviders?: DecideProviderView[];
}

export interface TeaserRowView {
  id: string;
  label: string;
  factory: string;
  durationMs: number;
  durationLabel: string;
  barPct: number;
  outputLabel: string;
  costLabel: string;
}
