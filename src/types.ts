export type Risk = 'low' | 'moderate' | 'high';
export type Role = 'patient' | 'clinician';
export type BodyArea = 'Face' | 'Arm' | 'Back' | 'Leg' | 'Other';

export interface User {
  /** Supabase user id in cloud mode; the email in on-device demo mode. */
  id: string;
  name: string;
  email: string;
  role: Role;
  licence?: string;
  createdAt: number;
}

export interface Prediction {
  label: string;
  confidence: number; // 0..1
}

export interface Feature {
  feature: string;
  /** 0..1 share, only when it is a measured quantity (e.g. heatmap coverage). */
  weight?: number;
}

export interface AnalysisResult {
  predictions: Prediction[]; // sorted, top-k
  /** Row-major Grad-CAM grid (camSize x camSize), values 0..1. */
  cam: number[];
  camSize: number;
  features: Feature[];
  risk: Risk;
  quality: 'Good' | 'Fair' | 'Poor';
  model: string;
  inferenceMs: number;
}

export interface Scan extends AnalysisResult {
  id: string;
  /** file:// URI of the persisted photo, or `sample:<name>` for bundled demo images. */
  imageUri: string;
  bodyArea: BodyArea;
  createdAt: number;
}

export interface Medication {
  name: string;
  kind: 'otc' | 'rx';
  note: string;
}

export interface Reference {
  source: string;
  detail: string;
  /** Web sources link back to the page. */
  url?: string;
}

/** One chat in the history list. Messages are stored separately, per conversation. */
export interface Conversation {
  id: string;
  title: string;
  /** The scan this conversation is about (optional; the scan may since have been deleted). */
  scanId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  createdAt: number;
  text: string;
  bullets?: string[];
  medications?: Medication[];
  references?: Reference[];
  /** True when the answer is grounded in retrieved textbook passages (so references are real). */
  grounded?: boolean;
  /** Possible emergency or serious condition: show a prominent "seek care" notice. */
  urgent?: boolean;
  /** The user's thumbs up/down on an assistant answer. */
  feedback?: 'up' | 'down';
}
