import 'dotenv/config';
import React, { useState } from 'react';
import { render, Box, Text, useInput, useApp, useStdout } from 'ink';
import TextInput from 'ink-text-input';
import SelectInput from 'ink-select-input';
import { Agent } from '@mastra/core/agent';
import { z } from 'zod';
import { Mastra } from '@mastra/core/mastra';
import * as fs from 'fs';
import * as path from 'path';
import sharp from 'sharp';
import { TreeBrowser } from './components/TreeBrowser.js';

// File browser helpers
interface FileItem {
  label: string;
  value: string;
  isDirectory: boolean;
}

function getFilesInDirectory(dirPath: string): FileItem[] {
  const items: FileItem[] = [];

  // Add parent directory option (unless at root)
  if (dirPath !== '/') {
    items.push({
      label: '📁 ..',
      value: path.dirname(dirPath),
      isDirectory: true
    });
  }

  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });

    // Sort: directories first, then files
    const sorted = entries.sort((a, b) => {
      if (a.isDirectory() && !b.isDirectory()) return -1;
      if (!a.isDirectory() && b.isDirectory()) return 1;
      return a.name.localeCompare(b.name);
    });

    for (const entry of sorted) {
      // Skip hidden files
      if (entry.name.startsWith('.')) continue;

      const fullPath = path.join(dirPath, entry.name);

      if (entry.isDirectory()) {
        items.push({
          label: `📁 ${entry.name}`,
          value: fullPath,
          isDirectory: true
        });
      } else if (entry.name.endsWith('.txt') || entry.name.endsWith('.md')) {
        items.push({
          label: `📄 ${entry.name}`,
          value: fullPath,
          isDirectory: false
        });
      }
    }
  } catch (e) {
    // Permission denied or other error
  }

  return items;
}

// Disable telemetry warning
(globalThis as any).___MASTRA_TELEMETRY___ = true;

// Interfaces following Rand's epistemology
interface OmittedMeasurement {
  dimension: string;      // e.g., 'size', 'color', 'tameness'
  range: string;          // e.g., 'tiny to large', 'red to green'
  retainedCharacteristic: string;  // what's kept: 'has size', 'has color'
}

interface ConceptNode {
  id: string;
  name: string;
  // Genus-differentia definition: "A [name] is a [genus] that [differentia]"
  genus: string;          // parent concept name
  differentia: string;    // essential characteristic(s) distinguishing from siblings
  ccd: string[];          // Conceptual Common Denominator - retained characteristics
  omittedMeasurements: OmittedMeasurement[];  // what measurements were dropped
  examples: string[];     // perceptual concretes
  children: ConceptNode[];
  parentId?: string;
}

interface Decision {
  timestamp: string;
  observation: string;
  operation: string;
  reasoning: string;
  scores: {
    measurementOmission: number;
    essentialPreservation: number;
    hierarchicalCompression: number;
  };
  omittedMeasurements?: string[];  // what was omitted in this operation
  result: string;
}

interface UsageStats {
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCost: number;  // in USD
  callCount: number;
}

// Claude Sonnet 4.5 pricing (per million tokens)
const PRICING = {
  input: 3.00,   // $3 per million input tokens
  output: 15.00  // $15 per million output tokens
};

function calculateCost(inputTokens: number, outputTokens: number): number {
  return (inputTokens * PRICING.input / 1_000_000) + (outputTokens * PRICING.output / 1_000_000);
}

interface StorageData {
  rootId: string;
  nodes: [string, any][];
  decisions: Decision[];
  usage?: UsageStats;
}

const STORAGE_PATH = path.join(process.cwd(), 'knowledge-graph.json');

// Serialization
function serializeForStorage(
  hierarchy: { root: ConceptNode; nodes: Map<string, ConceptNode> },
  decisions: Decision[],
  usage: UsageStats
): StorageData {
  const nodesArray: [string, any][] = [];
  hierarchy.nodes.forEach((node, id) => {
    nodesArray.push([id, {
      ...node,
      children: node.children.map(c => c.id)
    }]);
  });
  return { rootId: hierarchy.root.id, nodes: nodesArray, decisions, usage };
}

function deserializeFromStorage(data: StorageData): {
  hierarchy: { root: ConceptNode; nodes: Map<string, ConceptNode> };
  decisions: Decision[];
  usage: UsageStats;
} {
  const nodesMap = new Map<string, ConceptNode>();
  for (const [id, nodeData] of data.nodes) {
    nodesMap.set(id, { ...nodeData, children: [] });
  }
  for (const [id, nodeData] of data.nodes) {
    const node = nodesMap.get(id)!;
    // Filter out any undefined children (in case of corrupted data)
    node.children = nodeData.children
      .map((childId: string) => nodesMap.get(childId))
      .filter((child: ConceptNode | undefined): child is ConceptNode => child !== undefined);
  }
  return {
    hierarchy: { root: nodesMap.get(data.rootId)!, nodes: nodesMap },
    decisions: data.decisions || [],
    usage: data.usage || { totalInputTokens: 0, totalOutputTokens: 0, totalCost: 0, callCount: 0 }
  };
}

function loadData(): {
  hierarchy: { root: ConceptNode; nodes: Map<string, ConceptNode> };
  decisions: Decision[];
  usage: UsageStats;
} {
  if (fs.existsSync(STORAGE_PATH)) {
    try {
      const data = JSON.parse(fs.readFileSync(STORAGE_PATH, 'utf-8'));
      return deserializeFromStorage(data);
    } catch (e) { /* fall through */ }
  }

  const rootNode: ConceptNode = {
    id: 'root',
    name: 'Entity',
    genus: '',
    differentia: 'that which exists',
    ccd: ['existent'],
    omittedMeasurements: [],
    examples: [],
    children: []
  };

  return {
    hierarchy: { root: rootNode, nodes: new Map([['root', rootNode]]) },
    decisions: [],
    usage: { totalInputTokens: 0, totalOutputTokens: 0, totalCost: 0, callCount: 0 }
  };
}

function saveData(
  hierarchy: { root: ConceptNode; nodes: Map<string, ConceptNode> },
  decisions: Decision[],
  usage: UsageStats
): void {
  fs.writeFileSync(STORAGE_PATH, JSON.stringify(serializeForStorage(hierarchy, decisions, usage), null, 2));
}

// Track usage from API response
function trackUsage(response: any): void {
  if (response.usage) {
    // Handle different possible field names from various APIs
    const inputTokens = response.usage.promptTokens
      || response.usage.prompt_tokens
      || response.usage.inputTokens
      || response.usage.input_tokens
      || 0;
    const outputTokens = response.usage.completionTokens
      || response.usage.completion_tokens
      || response.usage.outputTokens
      || response.usage.output_tokens
      || 0;
    const cost = calculateCost(inputTokens, outputTokens);

    usage.totalInputTokens += inputTokens;
    usage.totalOutputTokens += outputTokens;
    usage.totalCost += cost;
    usage.callCount += 1;
  }
}

let { hierarchy, decisions, usage } = loadData();

// Pre-merge schema for fixing hierarchy before main operation
const PreMergeSchema = z.object({
  parentId: z.string().describe('Parent node ID where siblings will be merged'),
  childId1: z.string().describe('First sibling to merge'),
  childId2: z.string().describe('Second sibling to merge'),
  mergedName: z.string().describe('Name for the new merged concept'),
  mergedDifferentia: z.string().describe('Differentia for the merged concept'),
  mergedCCD: z.array(z.string()).describe('CCD for the merged concept')
});

// Structured output schema - Randian decision
const DecisionSchema = z.object({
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

type DecisionOutput = z.infer<typeof DecisionSchema>;

// Extraction schema for document import
const ExtractionSchema = z.object({
  observations: z.array(z.string()).describe('List of perceptual concretes extracted from the document - specific descriptions of observable things'),
  documentType: z.string().describe('Brief description of what kind of document this is')
});

type ExtractionOutput = z.infer<typeof ExtractionSchema>;

// Tool execution
function executeNewChild(params: any, observation: string, omittedMeasurements: string[]): string {
  if (!params.parentId) throw new Error(`Missing parentId for newChild operation`);
  const parent = findNode(params.parentId);
  if (!parent) throw new Error(`Parent not found: ${params.parentId}`);

  const newId = `node_${Date.now()}`;
  const newNode: ConceptNode = {
    id: newId,
    name: params.proposedName,
    genus: parent.name,
    differentia: params.proposedDifferentia || '',
    ccd: params.proposedCCD || [],
    omittedMeasurements: omittedMeasurements.map(m => ({
      dimension: m.split(' ')[0],
      range: m,
      retainedCharacteristic: `has ${m.split(' ')[0]}`
    })),
    examples: [observation],
    children: [],
    parentId: parent.id  // Use actual parent ID
  };
  parent.children.push(newNode);
  hierarchy.nodes.set(newId, newNode);
  return `Differentiated: "${params.proposedName}" (a ${parent.name} that ${params.proposedDifferentia})`;
}

// Helper to find node by ID or name
function findNode(idOrName: string): ConceptNode | undefined {
  // First try exact ID match
  let node = hierarchy.nodes.get(idOrName);
  if (node) return node;

  // Then try name match
  for (const [, n] of hierarchy.nodes) {
    if (n.name.toLowerCase() === idOrName.toLowerCase()) {
      return n;
    }
  }
  return undefined;
}

function executeMerge(params: any, omittedMeasurements: string[]): string {
  if (!params.parentId) throw new Error(`Missing parentId for merge operation`);
  if (!params.childId1) throw new Error(`Missing childId1 for merge operation`);
  if (!params.childId2) throw new Error(`Missing childId2 for merge operation`);

  const parent = findNode(params.parentId);
  const child1 = findNode(params.childId1);
  const child2 = findNode(params.childId2);

  if (!parent) throw new Error(`Parent not found: ${params.parentId}`);
  if (!child1) throw new Error(`Child1 not found: ${params.childId1}`);
  if (!child2) throw new Error(`Child2 not found: ${params.childId2}`);

  const merged: ConceptNode = {
    id: `merged_${Date.now()}`,
    name: params.mergedName,
    genus: parent.name,
    differentia: params.mergedDifferentia || '',
    ccd: params.mergedCCD || [],
    omittedMeasurements: [
      ...child1.omittedMeasurements,
      ...child2.omittedMeasurements,
      ...omittedMeasurements.map(m => ({
        dimension: m.split(' ')[0],
        range: m,
        retainedCharacteristic: `has ${m.split(' ')[0]}`
      }))
    ],
    examples: [...child1.examples, ...child2.examples],
    children: [...child1.children, ...child2.children],
    parentId: parent.id  // Use actual parent ID
  };

  merged.children.forEach(child => { child.parentId = merged.id; });
  hierarchy.nodes.set(merged.id, merged);
  parent.children = parent.children.filter(c => c.id !== child1.id && c.id !== child2.id);  // Use actual child IDs
  parent.children.push(merged);
  hierarchy.nodes.delete(child1.id);  // Use actual child IDs
  hierarchy.nodes.delete(child2.id);
  return `Integrated: "${child1.name}" + "${child2.name}" → "${params.mergedName}" (omitting: ${omittedMeasurements.join(', ')})`;
}

function executeSplit(params: any): string {
  const toSplit = hierarchy.nodes.get(params.childId);
  if (!toSplit || !toSplit.parentId) throw new Error('Invalid node for split');

  const parent = hierarchy.nodes.get(toSplit.parentId);
  if (!parent) throw new Error('Parent not found');

  const childCount = toSplit.children.length;
  toSplit.children.forEach(child => {
    child.parentId = toSplit.parentId;
    parent.children.push(child);
  });

  parent.children = parent.children.filter(c => c.id !== params.childId);
  hierarchy.nodes.delete(params.childId);
  return `Corrected: Split "${toSplit.name}" - previous integration was in error (promoted ${childCount} sub-concepts)`;
}

function executeClassify(params: any, observation: string): string {
  if (!params.conceptId) throw new Error(`Missing conceptId for classify operation`);
  const concept = findNode(params.conceptId);
  if (!concept) throw new Error(`Concept not found: ${params.conceptId}`);

  concept.examples.push(observation);
  return `Subsumed: new unit under "${concept.name}" (${concept.examples.length} concretes)`;
}

// Build hierarchy for prompt
function buildHierarchyPrompt(node: ConceptNode, indent = 0): string {
  const prefix = '  '.repeat(indent);
  const definition = node.genus
    ? `A ${node.name} is a ${node.genus} that ${node.differentia}`
    : node.differentia;
  let result = `${prefix}- ${node.name} [id: ${node.id}]\n`;
  result += `${prefix}  Definition: ${definition}\n`;
  if (node.ccd.length > 0) {
    result += `${prefix}  Conceptual Common Denominator:\n`;
    node.ccd.forEach(item => {
      result += `${prefix}    - ${item}\n`;
    });
  }
  if (node.omittedMeasurements.length > 0) {
    result += `${prefix}  Omitted: [${node.omittedMeasurements.map(m => m.range).join(', ')}]\n`;
  }
  if (node.examples.length > 0) {
    result += `${prefix}  Concretes (${node.examples.length}): ${node.examples.slice(-3).join('; ')}\n`;
  }
  for (const child of node.children) {
    if (child) {
      result += buildHierarchyPrompt(child, indent + 1);
    }
  }
  return result;
}

// Display hierarchy
function displayHierarchy(node: ConceptNode, indent = 0): string {
  const prefix = '  '.repeat(indent);
  let result = `${prefix}${node.name} (${node.examples.length})\n`;
  for (const child of node.children) {
    result += displayHierarchy(child, indent + 1);
  }
  return result;
}

// Trace reduction to perception
function traceToPerception(conceptId: string): string {
  const concept = hierarchy.nodes.get(conceptId);
  if (!concept) return 'Concept not found';

  let result = `REDUCTION TO PERCEPTION: ${concept.name}\n\n`;

  // Build chain from root
  const chain: ConceptNode[] = [];
  let current: ConceptNode | undefined = concept;
  while (current) {
    chain.unshift(current);
    current = current.parentId ? hierarchy.nodes.get(current.parentId) : undefined;
  }

  // Show telescoped definition
  result += 'Hierarchical Definition:\n';
  chain.forEach((node, i) => {
    const indent = '  '.repeat(i);
    if (node.genus) {
      result += `${indent}→ A ${node.name} is a ${node.genus} that ${node.differentia}\n`;
    } else {
      result += `${indent}→ ${node.name}: ${node.differentia}\n`;
    }
  });

  result += '\nMeasurements Omitted at Each Level:\n';
  chain.forEach((node, i) => {
    if (node.omittedMeasurements.length > 0) {
      result += `  ${node.name}: ${node.omittedMeasurements.map(m => m.range).join(', ')}\n`;
    }
  });

  result += '\nPerceptual Concretes (base of reduction):\n';
  concept.examples.forEach((ex, i) => {
    result += `  ${i + 1}. ${ex}\n`;
  });

  return result;
}

// The Randian agent
const randianAgent = new Agent({
  name: 'RandianConceptFormer',
  instructions: `You are an Objectivist Concept Formation Engine implementing Ayn Rand's epistemology from "Introduction to Objectivist Epistemology."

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

EXAMPLE - Adding "ceramic pot" when parent has: Vessel, Utensil, Furniture, Wall Decoration, Storage Structure
- That's 5 siblings - TOO MANY
- Recognize: Vessel + Utensil + "ceramic pot" all relate to food/cooking
- MERGE Vessel + Utensil → "Kitchen Item"
- Then classify "ceramic pot" under Kitchen Item
- Result: parent now has Kitchen Item, Furniture, Wall Decoration, Storage Structure (4 children - good!)

YOU MUST ACTIVELY MERGE. Do not just keep adding siblings.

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

IMPORTANT: Use exact node IDs. Root ID is "root". Prefer DEPTH over BREADTH.`,
  model: 'anthropic/claude-sonnet-4-5-20250929'
});

// Extraction agent for document import
const extractionAgent = new Agent({
  name: 'PerceptualExtractor',
  instructions: `Extract perceptual concretes from documents. A perceptual concrete is a specific description of something that could be directly observed - objects, actions, events with their particular qualities.

EXTRACT:
- "A red apple on a wooden table" (specific observable thing)
- "A dog barking at a passing car" (specific observable action)
- "Rain falling on a tin roof" (specific observable event)

DO NOT EXTRACT:
- "Apples are nutritious" (abstraction/generalization)
- "The concept of justice" (pure abstraction)
- "One should be honest" (normative statement)
- "The author argues that..." (meta-commentary)

Focus on concrete descriptions with perceptual details (colors, sizes, textures, sounds, locations, actions). Each observation should be a complete, standalone description.`,
  model: 'anthropic/claude-sonnet-4-5-20250929'
});

const mastra = new Mastra({
  agents: { randianAgent, extractionAgent }
});

// Extract observations from document
async function extractFromDocument(content: string): Promise<ExtractionOutput> {
  const agent = mastra.getAgent('extractionAgent');

  const prompt = `Extract all perceptual concretes from this document:

---
${content}
---

Return a list of specific, observable things described in the text.`;

  const response = await agent.generate(prompt, {
    output: ExtractionSchema
  });

  // Track usage
  trackUsage(response);

  return response.object as ExtractionOutput;
}

// Extract observations from image
async function extractFromImage(imageSource: string): Promise<ExtractionOutput> {
  const agent = mastra.getAgent('extractionAgent');

  let imageBuffer: Buffer;

  // Check if it's a URL or file path
  if (imageSource.startsWith('http://') || imageSource.startsWith('https://')) {
    // Fetch image from URL
    const response = await fetch(imageSource);
    if (!response.ok) {
      throw new Error(`Failed to fetch image: ${response.statusText}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    imageBuffer = Buffer.from(arrayBuffer);
  } else {
    // Local file
    const absolutePath = path.isAbsolute(imageSource)
      ? imageSource
      : path.join(process.cwd(), imageSource);

    imageBuffer = fs.readFileSync(absolutePath);
  }

  // Convert to PNG using sharp
  const pngBuffer = await sharp(imageBuffer)
    .png()
    .toBuffer();

  const base64 = pngBuffer.toString('base64');

  const imageContent = {
    type: 'image',
    image: `data:image/png;base64,${base64}`
  };

  // Build message with role and content array
  const message = {
    role: 'user' as const,
    content: [
      imageContent,
      {
        type: 'text',
        text: `Describe everything you can observe in this image in detail. Then extract all perceptual concretes - specific, observable things with their particular qualities (colors, sizes, positions, actions, textures, etc.).

Return a list of specific observations that could be directly perceived.`
      }
    ]
  };

  const response = await agent.generate([message] as any, {
    output: ExtractionSchema
  });

  // Track usage
  trackUsage(response);

  return response.object as ExtractionOutput;
}

// Batch processing results
interface BatchResult {
  total: number;
  processed: number;
  newConcepts: string[];
  classified: number;
  merged: number;
  errors: string[];
}

// Check hierarchy health - find nodes with too many children
function findUnhealthyNodes(): { nodeId: string; nodeName: string; childCount: number; children: string[] }[] {
  const unhealthy: { nodeId: string; nodeName: string; childCount: number; children: string[] }[] = [];

  hierarchy.nodes.forEach((node) => {
    if (node.children.length > 6) {
      unhealthy.push({
        nodeId: node.id,
        nodeName: node.name,
        childCount: node.children.length,
        children: node.children.map(c => `${c.name} [${c.id}]`)
      });
    }
  });

  return unhealthy;
}

// Process observation
async function processObservation(observation: string): Promise<{ decision: DecisionOutput; result: string; preMergeCount: number; preMergeResults: string[] }> {
  const agent = mastra.getAgent('randianAgent');

  // Check hierarchy health to inform the agent
  const unhealthyNodes = findUnhealthyNodes();

  let healthWarning = '';
  if (unhealthyNodes.length > 0) {
    healthWarning = `\n\nHIERARCHY VIOLATIONS DETECTED - USE preMerges TO FIX:\n`;
    for (const node of unhealthyNodes) {
      healthWarning += `- "${node.nodeName}" has ${node.childCount} children: ${node.children.join(', ')}\n`;
    }
    healthWarning += `\nYou MUST include preMerges to fix these violations before your main operation.`;
  }

  const prompt = `CURRENT CONCEPTUAL HIERARCHY:
${buildHierarchyPrompt(hierarchy.root)}
${healthWarning}

NEW PERCEPTUAL CONCRETE: "${observation}"

Analyze this observation according to Objectivist epistemology.

IMPORTANT: If any node has 7+ children, use the "preMerges" array to merge related siblings BEFORE your main operation. You can include multiple pre-merges to fix the hierarchy, then classify or add the observation.

Determine whether it differs from existing concepts by MEASUREMENT or by KIND, then choose the appropriate operation.`;

  const response = await agent.generate(prompt, {
    output: DecisionSchema
  });

  // Track usage
  trackUsage(response);

  const decision = response.object as DecisionOutput;

  // Validate decision structure
  if (!decision) {
    throw new Error('No decision returned from agent');
  }
  if (!decision.operation) {
    throw new Error('No operation specified in decision');
  }
  if (!decision.params) {
    throw new Error(`No params provided for ${decision.operation} operation`);
  }

  let result: string;
  const results: string[] = [];
  const preMergeResults: string[] = [];
  let preMergeCount = 0;

  // Execute pre-merges first to fix hierarchy
  if (decision.preMerges && decision.preMerges.length > 0) {
    for (const preMerge of decision.preMerges) {
      if (!preMerge) {
        results.push(`PRE-MERGE FAILED: Invalid preMerge entry`);
        continue;
      }
      try {
        const mergeResult = executeMerge({
          parentId: preMerge.parentId,
          childId1: preMerge.childId1,
          childId2: preMerge.childId2,
          mergedName: preMerge.mergedName,
          mergedDifferentia: preMerge.mergedDifferentia,
          mergedCCD: preMerge.mergedCCD
        }, []);
        results.push(`PRE-MERGE: ${mergeResult}`);
        preMergeResults.push(preMerge.mergedName || 'Unknown');
        preMergeCount++;
      } catch (err: any) {
        results.push(`PRE-MERGE FAILED: ${err.message}`);
      }
    }
  }

  // Execute main operation
  try {
    switch (decision.operation) {
      case 'newChild':
        result = executeNewChild(decision.params, observation, decision.omittedMeasurements || []);
        break;
      case 'merge':
        result = executeMerge(decision.params, decision.omittedMeasurements || []);
        break;
      case 'split':
        result = executeSplit(decision.params);
        break;
      case 'classify':
        result = executeClassify(decision.params, observation);
        break;
      default:
        throw new Error(`Unknown operation: ${decision.operation}`);
    }
  } catch (opErr: any) {
    throw new Error(`${decision.operation} failed: ${opErr.message}. Params: ${JSON.stringify(decision.params)}`);
  }

  results.push(result);
  result = results.join('\n');

  const decisionRecord: Decision = {
    timestamp: new Date().toISOString(),
    observation,
    operation: decision.operation,
    reasoning: decision.reasoning,
    scores: decision.scores,
    omittedMeasurements: decision.omittedMeasurements,
    result
  };
  decisions.push(decisionRecord);
  saveData(hierarchy, decisions, usage);

  return { decision, result, preMergeCount, preMergeResults };
}

// Get concept details
function getConceptDetails(conceptId: string): string | null {
  const concept = hierarchy.nodes.get(conceptId);
  if (!concept) return null;

  const definition = concept.genus
    ? `A ${concept.name} is a ${concept.genus} that ${concept.differentia}`
    : concept.differentia;

  let details = `${concept.name}\n${'='.repeat(concept.name.length)}\n\n`;
  details += `Definition: ${definition}\n\n`;
  if (concept.ccd.length > 0) {
    details += `Conceptual Common Denominator:\n`;
    concept.ccd.forEach(item => {
      details += `  - ${item}\n`;
    });
  }

  if (concept.omittedMeasurements.length > 0) {
    details += `\nOmitted Measurements:\n`;
    concept.omittedMeasurements.forEach(m => {
      details += `  - ${m.range}\n`;
    });
  }

  details += `\nConcretes (${concept.examples.length}):\n`;
  concept.examples.forEach((ex, i) => {
    details += `  ${i + 1}. ${ex}\n`;
  });

  if (concept.children.length > 0) {
    details += `\nSub-concepts: ${concept.children.map(c => c.name).join(', ')}\n`;
  }

  return details;
}

// ASCII Art Banner
const BANNER = `
 █████╗ ██╗   ██╗███╗   ██╗    ██████╗  █████╗ ███╗   ██╗██████╗
██╔══██╗╚██╗ ██╔╝████╗  ██║    ██╔══██╗██╔══██╗████╗  ██║██╔══██╗
███████║ ╚████╔╝ ██╔██╗ ██║    ██████╔╝███████║██╔██╗ ██║██║  ██║
██╔══██║  ╚██╔╝  ██║╚██╗██║    ██╔══██╗██╔══██║██║╚██╗██║██║  ██║
██║  ██║   ██║   ██║ ╚████║    ██║  ██║██║  ██║██║ ╚████║██████╔╝
╚═╝  ╚═╝   ╚═╝   ╚═╝  ╚═══╝    ╚═╝  ╚═╝╚═╝  ╚═╝╚═╝  ╚═══╝╚═════╝
        C O N C E P T   F O R M A T I O N   E N G I N E
`;

// Menu items with descriptions
interface MenuItem {
  label: string;
  value: string;
  description: string;
}

const menuItems: MenuItem[] = [
  {
    label: 'Add perceptual concrete',
    value: 'observe',
    description: 'Enter a specific observation to be integrated into the concept hierarchy'
  },
  {
    label: 'Import document',
    value: 'import',
    description: 'Extract perceptual concretes from a text file and process them in batch'
  },
  {
    label: 'Import from image',
    value: 'import-image',
    description: 'Describe an image and extract perceptual concretes from it'
  },
  {
    label: 'Browse hierarchy',
    value: 'browse',
    description: 'Navigate the tree of formed concepts with arrow keys'
  },
  {
    label: 'Inspect concept',
    value: 'inspect',
    description: 'View full details of a concept: definition, omitted measurements, concretes'
  },
  {
    label: 'Trace to perception',
    value: 'trace',
    description: 'Show how a concept reduces back to perceptual concretes through the hierarchy'
  },
  {
    label: 'Decision history',
    value: 'history',
    description: 'Review recent concept formation decisions and their reasoning'
  },
  {
    label: 'Stats & costs',
    value: 'stats',
    description: 'View concept count, API usage, and accumulated costs'
  },
  {
    label: 'Quit',
    value: 'quit',
    description: 'Exit the application'
  }
];

// Ayn Rand quotes on epistemology and concepts
const QUOTES = [
  "A concept is a mental integration of two or more units possessing the same distinguishing characteristic(s), with their particular measurements omitted.",
  "The task of man's consciousness is to perceive reality, not to create or invent it.",
  "Concepts are not arbitrary groupings, but objective integrations based on observed similarities and differences.",
  "Unit-economy is the purpose of concepts: to reduce countless concretes to single mental units.",
  "To define is to identify in terms of genus and differentia.",
  "Measurement is the identification of a relationship in numerical terms.",
  "The process of concept-formation is the process of observing differences and similarities.",
  "Every concept stands for a number of propositions.",
  "Abstractions as such do not exist: they are merely man's epistemological method of perceiving that which exists.",
  "The process of forming a concept is not complete until one has established the definition.",
  "Words transform concepts into mental entities.",
  "Knowledge is not acquired by arbitrary faith, but by observation, logic, and proof."
];

function getRandomQuote(): string {
  return QUOTES[Math.floor(Math.random() * QUOTES.length)];
}

// Ayn Rand-style commentary for each operation
const COMMENTARY: Record<string, string[]> = {
  newChild: [
    "A new distinction emerges from the chaos of the perceptual.",
    "The mind carves reality at its joints.",
    "Differentiation: the first act of a rational consciousness.",
    "To identify is to know. A new concept is born.",
    "The fog lifts. Another entity stands clearly defined."
  ],
  classify: [
    "Another instance recognized. The concept grows stronger.",
    "Unit-economy achieved. The mind grasps more with less.",
    "Pattern recognized. Reality confirms the abstraction.",
    "The concrete finds its proper place in the hierarchy.",
    "Integration complete. The unit joins its kind."
  ],
  merge: [
    "What seemed different reveals deeper unity.",
    "The mind ascends to a higher abstraction.",
    "Apparent distinctions dissolve into essential similarity.",
    "A broader concept emerges. Unit-economy increases.",
    "The hierarchy deepens. Understanding grows."
  ],
  split: [
    "Error corrected. False unity exposed.",
    "What seemed alike reveals essential difference.",
    "The mind refines its grasp on reality.",
    "A mistaken integration undone. Clarity restored.",
    "Precision demands we recognize true distinctions."
  ]
};

function getCommentary(operation: string): string {
  const comments = COMMENTARY[operation] || COMMENTARY.classify;
  return comments[Math.floor(Math.random() * comments.length)];
}

// CLI App
function App() {
  const { exit } = useApp();
  const { stdout } = useStdout();
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<'menu' | 'observe' | 'processing' | 'inspect' | 'trace' | 'import' | 'importing' | 'browse' | 'result' | 'import-image' | 'importing-image' | 'review-observations'>('menu');
  const [output, setOutput] = useState('');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [currentDir, setCurrentDir] = useState(process.cwd());
  const [fileItems, setFileItems] = useState<FileItem[]>([]);
  const [quote] = useState(() => getRandomQuote());
  const [suggestionIndex, setSuggestionIndex] = useState(0);
  const [pendingObservations, setPendingObservations] = useState<string[]>([]);
  const [selectedObservations, setSelectedObservations] = useState<Set<number>>(new Set());
  const [reviewIndex, setReviewIndex] = useState(0);
  const [commentary, setCommentary] = useState('');
  const [liveStats, setLiveStats] = useState({ newChild: 0, classify: 0, merge: 0, split: 0, preMerges: 0 });
  const [displayCost, setDisplayCost] = useState(0);
  const [lastObservation, setLastObservation] = useState('');
  const [lastPreMerges, setLastPreMerges] = useState<string[]>([]);
  const [lastOperation, setLastOperation] = useState('');

  const terminalHeight = stdout?.rows || 24;

  // Get filtered concept suggestions based on input
  const getConceptSuggestions = (searchText: string): { id: string; name: string }[] => {
    if (!searchText.trim()) {
      // Show all concepts when empty
      return Array.from(hierarchy.nodes.values())
        .filter(n => n.id !== 'root')
        .map(n => ({ id: n.id, name: n.name }))
        .slice(0, 8);
    }

    const lower = searchText.toLowerCase();
    return Array.from(hierarchy.nodes.values())
      .filter(n => n.name.toLowerCase().includes(lower) || n.id.toLowerCase().includes(lower))
      .map(n => ({ id: n.id, name: n.name }))
      .slice(0, 8);
  };

  const suggestions = (mode === 'inspect' || mode === 'trace') ? getConceptSuggestions(input) : [];

  useInput((inputKey, key) => {
    if (key.escape) {
      setMode('menu');
      setInput('');
      setError('');
      setOutput('');
      setSuggestionIndex(0);
      return;
    }

    // Browse mode handles its own input
    if (mode === 'browse') {
      return;
    }

    // Handle suggestion navigation in inspect/trace modes
    if (mode === 'inspect' || mode === 'trace') {
      if (key.downArrow) {
        setSuggestionIndex(Math.min(suggestionIndex + 1, suggestions.length - 1));
        return;
      }
      if (key.upArrow) {
        setSuggestionIndex(Math.max(0, suggestionIndex - 1));
        return;
      }
      if (key.tab && suggestions.length > 0) {
        // Fill input with selected suggestion
        setInput(suggestions[suggestionIndex].name);
        setSuggestionIndex(0);
        return;
      }
    }

    // Handle review observations mode
    if (mode === 'review-observations') {
      if (key.downArrow) {
        setReviewIndex(Math.min(reviewIndex + 1, pendingObservations.length - 1));
        return;
      }
      if (key.upArrow) {
        setReviewIndex(Math.max(0, reviewIndex - 1));
        return;
      }
      if (inputKey === ' ') {
        // Toggle selection
        const newSelected = new Set(selectedObservations);
        if (newSelected.has(reviewIndex)) {
          newSelected.delete(reviewIndex);
        } else {
          newSelected.add(reviewIndex);
        }
        setSelectedObservations(newSelected);
        return;
      }
      if (key.return) {
        // Process selected observations
        processSelectedObservations();
        return;
      }
    }
  });

  // Handle menu selection
  const handleMenuSelect = (item: { label: string; value: string }) => {
    setError('');

    switch (item.value) {
      case 'observe':
        setMode('observe');
        setOutput('');
        break;
      case 'browse':
        setMode('browse');
        setOutput('');
        break;
      case 'inspect':
        setMode('inspect');
        setOutput('');
        break;
      case 'trace':
        setMode('trace');
        setOutput('');
        break;
      case 'history':
        if (decisions.length === 0) {
          setOutput('No decisions yet.');
        } else {
          const historyOutput = `Decision History (${decisions.length} total)\n${'='.repeat(30)}\n\n` +
            decisions.slice().reverse().map((d, i) => {
              const omitted = d.omittedMeasurements?.length
                ? `\n  Omitted: ${d.omittedMeasurements.join(', ')}`
                : '';
              return `${decisions.length - i}. [${d.operation.toUpperCase()}] ${d.result}${omitted}\n   "${d.observation}"\n   ${d.reasoning}`;
            }).join('\n\n');
          setOutput(historyOutput);
        }
        setMode('result');
        break;
      case 'stats':
        const costStr = usage.totalCost < 0.01
          ? `$${(usage.totalCost * 100).toFixed(2)}¢`
          : `$${usage.totalCost.toFixed(4)}`;
        const statsOutput = `Stats & Costs\n${'='.repeat(30)}\n\n` +
          `Concepts: ${hierarchy.nodes.size}\n` +
          `Decisions: ${decisions.length}\n\n` +
          `API Usage:\n` +
          `  Calls: ${usage.callCount}\n` +
          `  Input tokens: ${usage.totalInputTokens.toLocaleString()}\n` +
          `  Output tokens: ${usage.totalOutputTokens.toLocaleString()}\n` +
          `  Total cost: ${costStr}\n\n` +
          `Storage: ${STORAGE_PATH}`;
        setOutput(statsOutput);
        setMode('result');
        break;
      case 'import':
        setMode('import');
        setOutput('');
        setCurrentDir(process.cwd());
        setFileItems(getFilesInDirectory(process.cwd()));
        break;
      case 'import-image':
        setMode('import-image');
        setOutput('');
        break;
      case 'quit':
        exit();
        break;
    }
  };

  // Handle file selection from browser
  const handleFileSelect = (item: { label: string; value: string }) => {
    const fileItem = fileItems.find(f => f.value === item.value);

    if (fileItem?.isDirectory) {
      // Navigate into directory
      setCurrentDir(item.value);
      setFileItems(getFilesInDirectory(item.value));
      return;
    }

    // File selected - process it
    processFile(item.value);
  };

  // Process selected file
  const processFile = async (filePath: string) => {
    setMode('importing');
    setOutput('Reading document...');
    setError('');

    try {
      // Read file
      const content = fs.readFileSync(filePath, 'utf-8');

      // Extract observations
      setOutput('Extracting perceptual concretes...');
      const extraction = await extractFromDocument(content);

      // Update display cost after extraction
      setDisplayCost(usage.totalCost);

      if (extraction.observations.length === 0) {
        setOutput('No perceptual concretes found in document.');
        setMode('result');
        return;
      }

      // Go to review mode
      setPendingObservations(extraction.observations);
      setSelectedObservations(new Set(extraction.observations.map((_, i) => i))); // All selected by default
      setReviewIndex(0);
      setOutput(`Found ${extraction.observations.length} observations from: ${extraction.documentType} (extraction cost: $${usage.totalCost.toFixed(4)})`);
      setMode('review-observations');
    } catch (err: any) {
      setError(err.message);
      setMode('menu');
    }
  };

  const handleObservationSubmit = async (value: string) => {
    if (!value.trim()) return;

    setMode('processing');
    setOutput('');
    setInput('');
    setError('');

    try {
      const { decision, result } = await processObservation(value);
      const scores = `M:${decision.scores.measurementOmission} E:${decision.scores.essentialPreservation} H:${decision.scores.hierarchicalCompression}`;
      let out = `${result}\n\nScores [${scores}]\n`;
      if (decision.omittedMeasurements.length > 0) {
        out += `Omitted: ${decision.omittedMeasurements.join(', ')}\n`;
      }
      out += `\n${decision.reasoning}`;
      setOutput(out);
    } catch (err: any) {
      setError(err.message);
    }

    setMode('menu');
  };

  const handleInspectSubmit = (value: string) => {
    // Use selected suggestion if available, otherwise use typed value
    const currentSuggestions = getConceptSuggestions(value);
    const selectedConcept = currentSuggestions.length > 0 ? currentSuggestions[suggestionIndex] : null;
    const searchValue = selectedConcept ? selectedConcept.name : value.trim();

    if (!searchValue) return;

    let details = getConceptDetails(searchValue);
    if (!details) {
      hierarchy.nodes.forEach((node) => {
        if (node.name.toLowerCase() === searchValue.toLowerCase()) {
          details = getConceptDetails(node.id);
        }
      });
    }

    if (details) {
      setOutput(details);
      setMode('result');
    } else {
      setError(`Concept not found: ${searchValue}`);
      setMode('menu');
    }
    setInput('');
    setSuggestionIndex(0);
  };

  const handleTraceSubmit = (value: string) => {
    // Use selected suggestion if available, otherwise use typed value
    const currentSuggestions = getConceptSuggestions(value);
    const selectedConcept = currentSuggestions.length > 0 ? currentSuggestions[suggestionIndex] : null;
    const searchValue = selectedConcept ? selectedConcept.name : value.trim();

    if (!searchValue) return;

    let conceptId = searchValue;
    hierarchy.nodes.forEach((node) => {
      if (node.name.toLowerCase() === searchValue.toLowerCase()) {
        conceptId = node.id;
      }
    });

    const trace = traceToPerception(conceptId);
    setOutput(trace);
    setInput('');
    setSuggestionIndex(0);
    setMode('result');
  };

  const handleImageSubmit = async (value: string) => {
    if (!value.trim()) return;

    setMode('importing-image');
    setOutput('Analyzing image...');
    setInput('');
    setError('');

    try {
      // Extract observations from image
      const extraction = await extractFromImage(value.trim());

      // Update display cost after extraction
      setDisplayCost(usage.totalCost);

      if (extraction.observations.length === 0) {
        setOutput('No perceptual concretes found in image.');
        setMode('result');
        return;
      }

      // Go to review mode
      setPendingObservations(extraction.observations);
      setSelectedObservations(new Set(extraction.observations.map((_, i) => i))); // All selected by default
      setReviewIndex(0);
      setOutput(`Found ${extraction.observations.length} observations from: ${extraction.documentType} (extraction cost: $${usage.totalCost.toFixed(4)})`);
      setMode('review-observations');
    } catch (err: any) {
      setError(err.message);
      setMode('menu');
    }
  };

  const processSelectedObservations = async () => {
    const observationsToProcess = pendingObservations.filter((_, i) => selectedObservations.has(i));

    if (observationsToProcess.length === 0) {
      setError('No observations selected');
      setMode('menu');
      return;
    }

    setMode('importing-image');
    setOutput(`Processing ${observationsToProcess.length} observations...`);
    setProgress({ current: 0, total: observationsToProcess.length });

    // Reset live stats
    setLiveStats({ newChild: 0, classify: 0, merge: 0, split: 0, preMerges: 0 });
    setCommentary('');
    setDisplayCost(usage.totalCost);
    setLastObservation('');
    setLastPreMerges([]);
    setLastOperation('');

    // Track results
    const result: BatchResult = {
      total: observationsToProcess.length,
      processed: 0,
      newConcepts: [],
      classified: 0,
      merged: 0,
      errors: []
    };

    // Process each observation
    for (let i = 0; i < observationsToProcess.length; i++) {
      setProgress({ current: i + 1, total: observationsToProcess.length });

      try {
        const { decision, preMergeCount, preMergeResults } = await processObservation(observationsToProcess[i]);
        result.processed++;

        // Update live stats and display cost
        setLiveStats(prev => ({
          ...prev,
          [decision.operation]: prev[decision.operation as keyof typeof prev] + 1,
          preMerges: prev.preMerges + preMergeCount
        }));
        setDisplayCost(usage.totalCost);

        // Set commentary for this operation with observation context
        const truncatedObs = observationsToProcess[i].length > 50
          ? observationsToProcess[i].slice(0, 50) + '...'
          : observationsToProcess[i];
        setLastObservation(truncatedObs);
        setLastPreMerges(preMergeResults);
        setCommentary(getCommentary(decision.operation));

        // Create descriptive operation string
        let opDescription = '';
        try {
          if (decision.operation === 'newChild') {
            const name = decision.params?.proposedName || 'Unknown';
            const parentNode = decision.params?.parentId ? hierarchy.nodes.get(decision.params.parentId) : null;
            const parent = parentNode?.name || 'Unknown';
            opDescription = `Created "${name}" under ${parent}`;
            result.newConcepts.push(name);
          } else if (decision.operation === 'classify') {
            const conceptNode = decision.params?.conceptId ? hierarchy.nodes.get(decision.params.conceptId) : null;
            const concept = conceptNode?.name || 'Unknown';
            opDescription = `Classified under "${concept}"`;
            result.classified++;
          } else if (decision.operation === 'merge') {
            const name = decision.params?.mergedName || 'Unknown';
            opDescription = `Merged siblings into "${name}"`;
            result.merged++;
          } else if (decision.operation === 'split') {
            opDescription = `Split concept for correction`;
          }
        } catch (descErr) {
          opDescription = `${decision.operation} operation`;
        }
        setLastOperation(opDescription);
      } catch (err: any) {
        result.errors.push(`${observationsToProcess[i].slice(0, 30)}...: ${err.message}`);
      }
    }

    // Format summary
    let summary = `Image Import Complete\n${'='.repeat(23)}\n\n`;
    summary += `Processed: ${result.processed}/${result.total} observations\n\n`;

    if (result.newConcepts.length > 0) {
      summary += `New concepts created (${result.newConcepts.length}):\n`;
      result.newConcepts.forEach(name => {
        summary += `  + ${name}\n`;
      });
      summary += '\n';
    }

    summary += `Classified: ${result.classified}\n`;
    summary += `Merged: ${result.merged}\n`;
    summary += `Total concepts: ${hierarchy.nodes.size}\n`;

    if (result.errors.length > 0) {
      summary += `\nErrors (${result.errors.length}):\n`;
      result.errors.forEach(e => {
        summary += `  ! ${e}\n`;
      });
    }

    setOutput(summary);
    setProgress({ current: 0, total: 0 });
    setPendingObservations([]);
    setSelectedObservations(new Set());
    setMode('result');
  };

  return (
    <Box flexDirection="column" padding={1} minHeight={terminalHeight}>
      {mode === 'menu' && (
        <Box flexDirection="column">
          <Text color="yellow">{BANNER}</Text>
          <Box marginBottom={1}>
            <Text color="gray" italic>"{quote}"</Text>
          </Box>
          <Box marginBottom={1}>
            <Text color="cyan">{hierarchy.nodes.size} concepts in knowledge graph</Text>
          </Box>
          <SelectInput
            items={menuItems}
            onSelect={handleMenuSelect}
            itemComponent={({ isSelected, label }) => {
              const item = menuItems.find(m => m.label === label);
              return (
                <Box flexDirection="column" marginBottom={1}>
                  <Text color={isSelected ? 'cyan' : 'white'} bold={isSelected}>
                    {isSelected ? '> ' : '  '}{label}
                  </Text>
                  <Text color="gray">    {item?.description}</Text>
                </Box>
              );
            }}
          />
          <Box marginTop={1}>
            <Text color="gray">ESC: Back</Text>
          </Box>
        </Box>
      )}

      {mode === 'browse' && (
        <TreeBrowser
          root={hierarchy.root}
          onExit={() => setMode('menu')}
        />
      )}

      {mode === 'import' && (
        <Box flexDirection="column">
          <Text color="yellow">Select file (.txt or .md):</Text>
          <Text color="gray">{currentDir}</Text>
          <Box marginTop={1}>
            <SelectInput
              items={fileItems.map(f => ({ label: f.label, value: f.value }))}
              onSelect={handleFileSelect}
            />
          </Box>
        </Box>
      )}

      {mode === 'importing' && (
        <Box flexDirection="column">
          {progress.total > 0 ? (
            <Box flexDirection="column">
              <Box>
                <Text color="yellow">Processing {progress.current}/{progress.total}...</Text>
                <Text color="gray"> (${displayCost.toFixed(4)})</Text>
              </Box>
              <Box marginTop={1}>
                <Text color="green">New: {liveStats.newChild}</Text>
                <Text color="gray"> | </Text>
                <Text color="cyan">Classified: {liveStats.classify}</Text>
                <Text color="gray"> | </Text>
                <Text color="magenta">Merged: {liveStats.merge}</Text>
                {liveStats.preMerges > 0 && (
                  <>
                    <Text color="gray"> | </Text>
                    <Text color="yellow">Pre-merged: {liveStats.preMerges}</Text>
                  </>
                )}
                {liveStats.split > 0 && (
                  <>
                    <Text color="gray"> | </Text>
                    <Text color="red">Split: {liveStats.split}</Text>
                  </>
                )}
              </Box>
              {lastPreMerges.length > 0 && (
                <Box marginTop={1}>
                  <Text color="yellow">Pre-merged: {lastPreMerges.join(', ')}</Text>
                </Box>
              )}
              {lastOperation && (
                <Box marginTop={1}>
                  <Text color="white">{lastOperation}</Text>
                </Box>
              )}
              {commentary && (
                <Box marginTop={1} flexDirection="column">
                  <Text color="gray" italic>AI Ayn Rand: "{commentary}"</Text>
                  {lastObservation && (
                    <Text color="gray" dimColor>  on: {lastObservation}</Text>
                  )}
                </Box>
              )}
            </Box>
          ) : (
            <Text color="yellow">{output || 'Importing...'}</Text>
          )}
        </Box>
      )}

      {mode === 'import-image' && (
        <Box flexDirection="column">
          <Text color="yellow">Enter image URL or file path:</Text>
          <Box>
            <Text color="green">&gt; </Text>
            <TextInput value={input} onChange={setInput} onSubmit={handleImageSubmit} />
          </Box>
          <Box flexDirection="column" marginTop={1}>
            <Text color="gray">Examples:</Text>
            <Text color="gray">  • https://example.com/photo.jpg</Text>
            <Text color="gray">  • /path/to/local/image.png</Text>
            <Text color="gray">  • ./relative/path/to/photo.webp</Text>
          </Box>
          <Box marginTop={1}>
            <Text color="gray" dimColor>Supported formats: .jpg, .jpeg, .png, .gif, .webp</Text>
          </Box>
        </Box>
      )}

      {mode === 'importing-image' && (
        <Box flexDirection="column">
          {progress.total > 0 ? (
            <Box flexDirection="column">
              <Box>
                <Text color="yellow">Processing {progress.current}/{progress.total}...</Text>
                <Text color="gray"> (${displayCost.toFixed(4)})</Text>
              </Box>
              <Box marginTop={1}>
                <Text color="green">New: {liveStats.newChild}</Text>
                <Text color="gray"> | </Text>
                <Text color="cyan">Classified: {liveStats.classify}</Text>
                <Text color="gray"> | </Text>
                <Text color="magenta">Merged: {liveStats.merge}</Text>
                {liveStats.preMerges > 0 && (
                  <>
                    <Text color="gray"> | </Text>
                    <Text color="yellow">Pre-merged: {liveStats.preMerges}</Text>
                  </>
                )}
                {liveStats.split > 0 && (
                  <>
                    <Text color="gray"> | </Text>
                    <Text color="red">Split: {liveStats.split}</Text>
                  </>
                )}
              </Box>
              {lastPreMerges.length > 0 && (
                <Box marginTop={1}>
                  <Text color="yellow">Pre-merged: {lastPreMerges.join(', ')}</Text>
                </Box>
              )}
              {lastOperation && (
                <Box marginTop={1}>
                  <Text color="white">{lastOperation}</Text>
                </Box>
              )}
              {commentary && (
                <Box marginTop={1} flexDirection="column">
                  <Text color="gray" italic>AI Ayn Rand: "{commentary}"</Text>
                  {lastObservation && (
                    <Text color="gray" dimColor>  on: {lastObservation}</Text>
                  )}
                </Box>
              )}
            </Box>
          ) : (
            <Text color="yellow">{output || 'Analyzing image...'}</Text>
          )}
        </Box>
      )}

      {mode === 'review-observations' && (
        <Box flexDirection="column">
          <Text color="yellow">Review Extracted Observations ({selectedObservations.size}/{pendingObservations.length} selected)</Text>
          <Text color="gray" dimColor>{output}</Text>
          <Box flexDirection="column" marginTop={1}>
            {pendingObservations.map((obs, i) => {
              const isSelected = selectedObservations.has(i);
              const isCursor = i === reviewIndex;
              return (
                <Box key={i}>
                  <Text color={isCursor ? 'cyan' : 'white'} bold={isCursor}>
                    {isCursor ? '> ' : '  '}
                    {isSelected ? '[x] ' : '[ ] '}
                    {obs.length > 70 ? obs.slice(0, 70) + '...' : obs}
                  </Text>
                </Box>
              );
            })}
          </Box>
          <Box marginTop={1} flexDirection="column">
            <Text color="gray">↑↓ Navigate  Space: Toggle  Enter: Process selected  ESC: Cancel</Text>
          </Box>
        </Box>
      )}

      {mode === 'observe' && (
        <Box flexDirection="column">
          <Text color="yellow">Enter perceptual concrete:</Text>
          <Box>
            <Text color="green">&gt; </Text>
            <TextInput value={input} onChange={setInput} onSubmit={handleObservationSubmit} />
          </Box>
          <Box flexDirection="column" marginTop={1}>
            <Text color="gray">Examples of perceptual concretes:</Text>
            <Text color="gray">  • "A red apple sitting on a wooden table"</Text>
            <Text color="gray">  • "Standing quad stretch, 30 seconds each leg"</Text>
            <Text color="gray">  • "A golden retriever playing fetch in the park"</Text>
            <Text color="gray">  • "Reading 'The Fountainhead' for 2 hours"</Text>
            <Text color="gray">  • "Morning jog around the neighborhood, 20 minutes"</Text>
          </Box>
          <Box marginTop={1}>
            <Text color="gray" dimColor>Describe specific, observable things with particular details</Text>
          </Box>
        </Box>
      )}

      {mode === 'inspect' && (
        <Box flexDirection="column">
          <Text color="yellow">Enter concept name or ID:</Text>
          <Box>
            <Text color="green">&gt; </Text>
            <TextInput
              value={input}
              onChange={(value) => {
                setInput(value);
                setSuggestionIndex(0);
              }}
              onSubmit={handleInspectSubmit}
            />
          </Box>
          {suggestions.length > 0 && (
            <Box flexDirection="column" marginTop={1}>
              <Text color="gray">Suggestions (↑↓ navigate, Tab to select):</Text>
              {suggestions.map((s, i) => (
                <Text
                  key={s.id}
                  color={i === suggestionIndex ? 'cyan' : 'gray'}
                  bold={i === suggestionIndex}
                >
                  {i === suggestionIndex ? '  > ' : '    '}{s.name}
                </Text>
              ))}
            </Box>
          )}
        </Box>
      )}

      {mode === 'trace' && (
        <Box flexDirection="column">
          <Text color="yellow">Trace concept to perception - enter name or ID:</Text>
          <Box>
            <Text color="green">&gt; </Text>
            <TextInput
              value={input}
              onChange={(value) => {
                setInput(value);
                setSuggestionIndex(0);
              }}
              onSubmit={handleTraceSubmit}
            />
          </Box>
          {suggestions.length > 0 && (
            <Box flexDirection="column" marginTop={1}>
              <Text color="gray">Suggestions (↑↓ navigate, Tab to select):</Text>
              {suggestions.map((s, i) => (
                <Text
                  key={s.id}
                  color={i === suggestionIndex ? 'cyan' : 'gray'}
                  bold={i === suggestionIndex}
                >
                  {i === suggestionIndex ? '  > ' : '    '}{s.name}
                </Text>
              ))}
            </Box>
          )}
        </Box>
      )}

      {mode === 'processing' && (
        <Box>
          <Text color="yellow">Forming concept...</Text>
        </Box>
      )}

      {mode === 'result' && (
        <Box flexDirection="column">
          <Box flexDirection="column" flexGrow={1}>
            <Text>{output}</Text>
          </Box>
          <Box marginTop={1}>
            <Text color="gray">Press ESC to return to menu</Text>
          </Box>
        </Box>
      )}

      {error && mode !== 'result' && (
        <Box marginTop={1}>
          <Text color="red">Error: {error}</Text>
        </Box>
      )}

      {output && mode !== 'result' && mode !== 'menu' && (
        <Box marginTop={1} flexDirection="column">
          <Text>{output}</Text>
        </Box>
      )}
    </Box>
  );
}

render(<App />);
