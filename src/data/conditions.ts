// Local condition knowledge: names match the model's 23 output classes (tools/labels_dermnet23.json).
// Educational summaries only, used for the demo assistant and screening-urgency levels. With the
// assistant configured, answers come from Gemini grounded in retrieved textbook passages instead.

import type { Medication, Risk } from '@/types';

export interface ConditionInfo {
  label: string;
  /** Screening urgency for this class, not a diagnosis. */
  risk: Risk;
  summary: string;
  /** Visual features usually associated with this condition (general knowledge, not model output). */
  typical: string[];
  differential?: string;
  care: string[];
  medications: Medication[];
}


const SEE_DOCTOR = 'See a doctor or dermatologist for a proper assessment';

export const CONDITIONS: ConditionInfo[] = [
  {
    label: 'Acne and Rosacea',
    risk: 'low',
    summary: 'Inflammation of hair follicles and oil glands causing papules, pustules and redness.',
    typical: ['Inflammatory papules', 'Pustules', 'Redness around lesions'],
    differential: 'Acne has comedones (blackheads and whiteheads); rosacea usually lacks comedones and shows persistent central facial redness.',
    care: ['Wash twice daily with a gentle cleanser', 'Use non-comedogenic skincare and sunscreen', 'Avoid picking or squeezing spots'],
    medications: [
      { name: 'Benzoyl peroxide 2.5–5%', kind: 'otc', note: 'Start on alternate days' },
      { name: 'Adapalene 0.1% gel', kind: 'otc', note: 'Apply at night' },
      { name: 'Topical or oral antibiotic', kind: 'rx', note: 'Clinician review required' },
    ],
  },
  {
    label: 'Actinic Keratosis / BCC / Malignant Lesions',
    risk: 'high',
    summary: 'Sun-related precancerous or cancerous skin growths. These need professional assessment.',
    typical: ['Rough, scaly patch on sun-exposed skin', 'Pearly or waxy bump', 'Sore that does not heal'],
    care: ['See a dermatologist promptly', 'Protect the area from the sun', 'Do not scratch or pick at the lesion'],
    medications: [],
  },
  {
    label: 'Atopic Dermatitis',
    risk: 'low',
    summary: 'A chronic, relapsing form of eczema often linked with asthma or hay fever.',
    typical: ['Flexural distribution (skin folds)', 'Dry, xerotic skin', 'Scratch marks'],
    differential: 'Atopic dermatitis favours skin folds and is intensely itchy; contact dermatitis follows the area exposed to an irritant or allergen.',
    care: ['Keep a consistent daily moisturising routine', 'Keep nails short to reduce scratch damage', 'Track flares to find personal triggers'],
    medications: [
      { name: 'Thick emollient or ointment', kind: 'otc', note: 'Apply after bathing' },
      { name: 'Topical corticosteroid (moderate)', kind: 'rx', note: 'Clinician review required' },
    ],
  },
  {
    label: 'Bullous Disease',
    risk: 'moderate',
    summary: 'Blistering conditions such as pemphigoid or pemphigus.',
    typical: ['Fluid-filled blisters', 'Raw erosions where blisters have broken'],
    care: [SEE_DOCTOR, 'Do not burst blisters', 'Keep the area clean and covered'],
    medications: [],
  },
  {
    label: 'Cellulitis / Impetigo / Bacterial Infections',
    risk: 'moderate',
    summary: 'Bacterial skin infections. Cellulitis causes spreading redness; impetigo causes crusted sores.',
    typical: ['Spreading redness with warmth', 'Honey-coloured crusts (impetigo)'],
    care: ['Seek medical care the same day if redness spreads quickly, or with fever or increasing pain', 'Keep the area clean', 'Avoid sharing towels'],
    medications: [],
  },
  {
    label: 'Eczema',
    risk: 'low',
    summary: 'A common, non-contagious inflammatory condition causing dry, itchy, red skin.',
    typical: ['Ill-defined red patches', 'Fine surface scaling', 'Thickened skin from scratching'],
    differential: 'Eczema usually has poorly defined borders and fine scale, while psoriasis tends to form sharply demarcated plaques with thicker, silvery scale.',
    care: ['Moisturise at least twice daily with a fragrance-free emollient', 'Use lukewarm water and mild, soap-free cleansers', 'Identify and avoid triggers such as wool, sweat or harsh detergents'],
    medications: [
      { name: 'Ceramide-based emollient', kind: 'otc', note: 'Apply twice daily' },
      { name: 'Hydrocortisone 1% cream', kind: 'otc', note: 'Short-term use only' },
      { name: 'Topical calcineurin inhibitor', kind: 'rx', note: 'Clinician review required' },
    ],
  },
  {
    label: 'Exanthems and Drug Eruptions',
    risk: 'moderate',
    summary: 'Widespread rashes, often from a viral illness or a reaction to a medicine.',
    typical: ['Widespread red rash', 'Symmetrical spread'],
    care: ['If the rash began after starting a medicine, contact your doctor', 'Seek urgent care for blistering, mouth sores, facial swelling or fever'],
    medications: [],
  },
  {
    label: 'Hair Loss / Alopecia',
    risk: 'low',
    summary: 'Thinning or loss of hair, either patchy or diffuse, with many possible causes.',
    typical: ['Patchy or diffuse thinning', 'Smooth bald patches (alopecia areata)'],
    care: [SEE_DOCTOR, 'Avoid tight hairstyles and harsh treatments', 'A blood test may be needed to look for causes'],
    medications: [],
  },
  {
    label: 'Herpes / HPV / STDs',
    risk: 'moderate',
    summary: 'Skin signs of viral or sexually transmitted infections.',
    typical: ['Clustered blisters or sores', 'Wart-like growths'],
    care: [SEE_DOCTOR + ' and discuss testing', 'Avoid skin-to-skin contact until assessed'],
    medications: [],
  },
  {
    label: 'Light Diseases / Pigmentation Disorders',
    risk: 'low',
    summary: 'Conditions that change skin colour or cause sensitivity to light.',
    typical: ['Lighter or darker patches', 'Well-defined colour change'],
    care: ['Use broad-spectrum SPF 50 daily', SEE_DOCTOR + ' if patches are spreading or changing'],
    medications: [],
  },
  {
    label: 'Lupus / Connective Tissue Diseases',
    risk: 'moderate',
    summary: 'Autoimmune conditions that can affect the skin and other organs.',
    typical: ['Butterfly-shaped rash across cheeks and nose', 'Rash that worsens in sunlight'],
    care: [SEE_DOCTOR, 'Protect the skin from sunlight', 'Mention any joint pain, fatigue or mouth ulcers'],
    medications: [],
  },
  {
    label: 'Melanoma / Nevi / Moles',
    risk: 'high',
    summary: 'A pigmented lesion. Most moles are benign, but changing or irregular lesions need professional review.',
    typical: ['Asymmetric shape or pigmentation', 'Irregular border', 'More than one colour'],
    differential: 'Use the ABCDE rule: Asymmetry, Border irregularity, Colour variation, Diameter over 6 mm, Evolution over time. Any of these warrants a dermatologist visit.',
    care: ['Book a dermatologist appointment for assessment', 'Photograph the lesion monthly to track changes', 'Use broad-spectrum SPF 50 sunscreen daily'],
    medications: [],
  },
  {
    label: 'Nail Fungus / Nail Disease',
    risk: 'low',
    summary: 'Changes to the nails, most often from fungal infection.',
    typical: ['Thickened, discoloured nails', 'Crumbly nail edges'],
    care: ['Keep nails short and dry', 'Avoid sharing nail tools', SEE_DOCTOR + ' before starting treatment'],
    medications: [],
  },
  {
    label: 'Poison Ivy / Contact Dermatitis',
    risk: 'low',
    summary: 'A rash caused by skin contact with an irritant or allergen.',
    typical: ['Itchy red rash at the contact site', 'Streaks or small blisters'],
    care: ['Wash the area with soap and water', 'Avoid the trigger', 'Seek care if the rash is widespread or on the face'],
    medications: [],
  },
  {
    label: 'Psoriasis / Lichen Planus',
    risk: 'moderate',
    summary: 'Psoriasis is an immune-mediated condition causing thick, scaly, well-defined plaques.',
    typical: ['Sharply bordered plaque', 'Silvery scale', 'Symmetrical distribution'],
    differential: 'Psoriasis plaques have sharp borders and thick silvery scale; eczema is less well defined with finer scale.',
    care: ['Moisturise to soften scale', 'Short periods of sunlight may help some people', 'Avoid skin injury, which can trigger new plaques'],
    medications: [
      { name: 'Salicylic acid preparation', kind: 'otc', note: 'Softens scale' },
      { name: 'Coal tar preparation', kind: 'otc', note: 'May reduce scaling' },
      { name: 'Vitamin D analogue / topical steroid', kind: 'rx', note: 'Clinician review required' },
    ],
  },
  {
    label: 'Scabies / Lyme / Infestations',
    risk: 'moderate',
    summary: 'Skin reactions to mites, ticks and other infestations.',
    typical: ['Intensely itchy small bumps or burrows (scabies)', 'Expanding ring-shaped rash after a tick bite (Lyme)'],
    care: [SEE_DOCTOR, 'A rash after a tick bite needs prompt medical attention', 'Wash bedding and clothing in hot water'],
    medications: [],
  },
  {
    label: 'Seborrheic Keratoses / Benign Tumors',
    risk: 'low',
    summary: 'Common benign growths with a waxy, "stuck-on" appearance, more frequent with age.',
    typical: ['Stuck-on appearance', 'Waxy, rough surface', 'Well-defined edge'],
    differential: 'Seborrheic keratoses look waxy and stuck on; a rapidly changing pigmented lesion should be checked to rule out melanoma.',
    care: ['No treatment is needed unless irritated', 'Avoid picking or scratching the lesion', 'See a doctor if it changes quickly or bleeds'],
    medications: [{ name: 'Cryotherapy or removal', kind: 'rx', note: 'Clinician procedure' }],
  },
  {
    label: 'Systemic Disease',
    risk: 'moderate',
    summary: 'Skin signs that can reflect a condition affecting other parts of the body.',
    typical: [],
    care: [SEE_DOCTOR + ' for a full evaluation', 'Mention any other symptoms you have noticed'],
    medications: [],
  },
  {
    label: 'Tinea / Ringworm / Candidiasis / Fungal',
    risk: 'moderate',
    summary: 'A superficial fungal infection, often ring-shaped with a scaly, raised edge.',
    typical: ['Ring-shaped lesion', 'Scaly, active border', 'Clearing in the centre'],
    differential: 'Tinea shows an active scaly border with central clearing; nummular eczema forms coin-shaped patches without clearing.',
    care: ['Keep the area clean and dry', 'Avoid sharing towels or clothing', 'Continue treatment for 1–2 weeks after it clears'],
    medications: [
      { name: 'Clotrimazole 1% cream', kind: 'otc', note: 'Twice daily' },
      { name: 'Terbinafine 1% cream', kind: 'otc', note: 'Once or twice daily' },
      { name: 'Oral antifungal', kind: 'rx', note: 'Clinician review required' },
    ],
  },
  {
    label: 'Urticaria / Hives',
    risk: 'low',
    summary: 'Raised, itchy welts that usually appear and fade within 24 hours.',
    typical: ['Raised wheals', 'Surrounding redness', 'Moves or fades within hours'],
    differential: 'Individual hives fade within a day; lesions lasting longer or leaving bruising should be assessed for urticarial vasculitis.',
    care: ['Note possible triggers such as foods or medicines', 'Wear loose clothing and keep cool', 'Seek urgent care if lips, tongue or breathing are affected'],
    medications: [
      { name: 'Non-sedating antihistamine', kind: 'otc', note: 'Once daily' },
      { name: 'Higher-dose antihistamine plan', kind: 'rx', note: 'Clinician review required' },
    ],
  },
  {
    label: 'Vascular Tumors',
    risk: 'low',
    summary: 'Growths made of blood vessels, such as hemangiomas, most of which are benign.',
    typical: ['Red or purple raised lesion', 'Well-defined edge'],
    care: [SEE_DOCTOR + ' if it bleeds, grows quickly or changes'],
    medications: [],
  },
  {
    label: 'Vasculitis',
    risk: 'moderate',
    summary: 'Inflammation of blood vessels that can show in the skin.',
    typical: ['Raised purple spots (palpable purpura)', 'Often on the lower legs'],
    care: [SEE_DOCTOR + ' promptly', 'Mention any fever, joint pain or new medicines'],
    medications: [],
  },
  {
    label: 'Warts / Molluscum / Viral Infections',
    risk: 'low',
    summary: 'Common viral skin growths that are usually harmless but can spread.',
    typical: ['Rough skin-coloured growths (warts)', 'Small dome-shaped bumps with a central dimple (molluscum)'],
    care: ['Avoid picking, which spreads the virus', 'Do not share towels', SEE_DOCTOR + ' if widespread or painful'],
    medications: [],
  },
];

export const LABELS = CONDITIONS.map((c) => c.label);

export function conditionInfo(label: string): ConditionInfo {
  return (
    CONDITIONS.find((c) => c.label === label) ?? {
      label,
      risk: 'moderate',
      summary: 'No further information is available for this result.',
      typical: [],
      care: [SEE_DOCTOR],
      medications: [],
    }
  );
}
