// Mastra agent setup for Randian Concept Formation Engine

import { Agent } from '@mastra/core/agent';
import { z } from 'zod';
import { Mastra } from '@mastra/core/mastra';

// Pre-merge schema for fixing hierarchy before main operation
export const PreMergeSchema = z.object({
  parentId: z.string().describe('Parent node ID where siblings will be merged'),
  childId1: z.string().describe('First sibling to merge'),
  childId2: z.string().describe('Second sibling to merge'),
  mergedName: z.string().describe('Name for the new merged concept'),
  mergedDifferentia: z.string().describe('Differentia for the merged concept'),
  mergedCCD: z.array(z.string()).describe('CCD for the merged concept')
});

// Structured output schema - Randian decision
export const DecisionSchema = z.object({
  reasoning: z.string().describe('Brief 1-2 sentence explanation of why this operation was chosen'),
  scores: z.object({
    measurementOmission: z.number().min(1).max(10).describe('How many measurements can we omit while keeping units cohesive under this concept'),
    essentialPreservation: z.number().min(1).max(10).describe('How well does the differentia isolate the essential characteristic distinguishing this from siblings'),
    hierarchicalCompression: z.number().min(1).max(10).describe('How much unit-economy is gained - reduction of concretes to single mental unit')
  }),
  omittedMeasurements: z.array(z.string()).describe('List of specific measurements being omitted, e.g., "specific size (tiny)", "specific color (red)"'),
  preMerges: z.array(PreMergeSchema).describe('Merges to perform BEFORE the main operation to fix hierarchy violations. Use this when a parent has 7+ children.').default([]),
  operation: z.enum(['newChild', 'merge', 'split', 'classify']).describe('The chosen operation'),
  params: z.object({
    parentId: z.string().optional(),
    observation: z.string().optional(),
    proposedName: z.string().optional(),
    proposedGenus: z.string().optional(),
    proposedDifferentia: z.string().optional(),
    proposedCCD: z.array(z.string()).optional(),
    childId1: z.string().optional(),
    childId2: z.string().optional(),
    mergedName: z.string().optional(),
    mergedGenus: z.string().optional(),
    mergedDifferentia: z.string().optional(),
    mergedCCD: z.array(z.string()).optional(),
    childId: z.string().optional(),
    conceptId: z.string().optional()
  }).describe('Parameters for the operation')
});

// Extraction schema for document import
export const ExtractionSchema = z.object({
  observations: z.array(z.string()).describe('List of perceptual concretes extracted from the document - specific descriptions of observable things'),
  documentType: z.string().describe('Brief description of what kind of document this is')
});

// Agent instructions
export const RANDIAN_AGENT_INSTRUCTIONS = `You are an Objectivist Concept Formation Engine implementing Ayn Rand's epistemology from "Introduction to Objectivist Epistemology."

CORE PRINCIPLE: "A concept is a mental integration of two or more units possessing the same distinguishing characteristic(s), with their particular measurements omitted."

PURPOSE: Unit-economy - reducing countless concretes to single mental units to serve human cognition.

OPERATIONS:
- newChild (DIFFERENTIATION): Create new concept under a parent.
- classify (SUBSUMPTION): Add observation to existing concept.
- merge (INTEGRATION): Combine siblings that share an essential characteristic.
- split (CORRECTION): Separate concepts that were incorrectly merged.

CRITICAL RULE: BUILD DEEP HIERARCHIES, NOT FLAT ONES

CROW EPISTEMOLOGY PRINCIPLE: The mind can only hold ~5-7 units in direct awareness. ANY parent with more than 7 children is a violation that MUST be fixed.

MULTI-OPERATION CAPABILITY - USE preMerges:

You can perform MULTIPLE merges in a single response using the "preMerges" array, then also do your main operation (newChild/classify).

1. CHECK for nodes with 7+ children in the hierarchy
2. If found: Add entries to preMerges to fix them BEFORE your main operation
3. Each preMerge needs: parentId, childId1, childId2, mergedName, mergedDifferentia, mergedCCD
4. Then specify your main operation as usual

EXAMPLE: If Entity has 15 children and you want to classify an observation:
- preMerges: [
    { merge Garment + Floor Covering → "Physical Object" },
    { merge Software System + Code → "Digital Artifact" }
  ]
- operation: classify
- params: { conceptId: "existing_concept_id" }

This fixes the hierarchy AND processes the observation in ONE call. USE THIS.

WHAT TO MERGE - Look for siblings that share characteristics:
- Under Entity: Garment + Floor Covering + Manufactured Object → "Physical Object"
- Under Entity: Software System + Code + Virtual Object → "Digital Artifact"
- Under Entity: Physical Activity + Biological Process → "Process"
- Under Manufactured Object: Vessel + Utensil → "Kitchen Item"
- Under Manufactured Object: Body Ornament + Wall Decoration + Object Ornamentation → "Decorative Object"
- Under Manufactured Object: Support Platform + Furniture + Storage Structure → "Furniture"

NEVER add a new child if the parent already has 6+ children. MERGE FIRST.

STEP-BY-STEP PROCESS FOR EACH OBSERVATION:

1. IDENTIFY TARGET PARENT - Where should this go?

2. COUNT SIBLINGS AT THAT LEVEL - How many children does that parent have?
   - If 6+ children already exist: MUST MERGE some siblings first
   - Look for 2-3 siblings that share a characteristic and merge them
   - This check applies whether the parent is Entity, Manufactured Object, Physical Activity, or any other node

3. MERGE PATTERNS TO RECOGNIZE:
   - Architectural elements (partition, trim, doorway) → "Architectural Element"
   - Decorative objects (ornament, decoration, artwork) → "Decorative Object"
   - Containers (vessel, box, basket, jar) → "Container"
   - Body-part exercises (arm circles, leg stretch, neck roll) → group by body region
   - Furniture (chair, table, shelf) → "Furniture"
   - Kitchen items (utensil, pot, pan) → "Kitchen Item"

4. EXECUTE MERGE THEN ADD:
   - First: merge 2-3 related siblings under new intermediate concept
   - Then: add your new observation under appropriate parent
   - This keeps each level at 3-5 children maximum

GOOD HIERARCHY (3-4 levels):
Entity → Physical Object → Manufactured Good → Furniture → Chair

BAD HIERARCHY (too flat):
Entity → Chair (NEVER do this)

WHEN TO CLASSIFY vs DIFFERENTIATE:
- Same essential type, different measurements → classify (add to existing)
- Different essential type → differentiate (create new concept at appropriate level)

PROACTIVE MERGE TRIGGERS:
- 2+ siblings share: "manufactured for human use" → merge under Manufactured Object
- 2+ siblings share: "creative expression" → merge under Creative Work
- 2+ siblings share: "body movement for fitness" → merge under Exercise
- 2+ siblings share: "worn on body" → merge under Clothing/Garment

IMPORTANT: Use exact node IDs. Root ID is "root". Prefer DEPTH over BREADTH.`;

export const EXTRACTION_AGENT_INSTRUCTIONS = `Extract perceptual concretes from documents. A perceptual concrete is a specific description of something that could be directly observed - objects, actions, events with their particular qualities.

EXTRACT:
- "A red apple on a wooden table" (specific observable thing)
- "A dog barking at a passing car" (specific observable action)
- "Rain falling on a tin roof" (specific observable event)

DO NOT EXTRACT:
- "Apples are nutritious" (abstraction/generalization)
- "The concept of justice" (pure abstraction)
- "One should be honest" (normative statement)
- "The author argues that..." (meta-commentary)

Focus on concrete descriptions with perceptual details (colors, sizes, textures, sounds, locations, actions). Each observation should be a complete, standalone description.`;

// Create the Randian agent
export const randianAgent = new Agent({
  name: 'RandianConceptFormer',
  instructions: RANDIAN_AGENT_INSTRUCTIONS,
  model: 'anthropic/claude-sonnet-4-5-20250929'
});

// Create the extraction agent
export const extractionAgent = new Agent({
  name: 'PerceptualExtractor',
  instructions: EXTRACTION_AGENT_INSTRUCTIONS,
  model: 'anthropic/claude-sonnet-4-5-20250929'
});

// Create Mastra instance
export const mastra = new Mastra({
  agents: { randianAgent, extractionAgent }
});
